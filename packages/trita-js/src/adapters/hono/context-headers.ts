import type { Context } from "hono";
import { SHARED_CACHE_CONTROL_HEADERS } from "../../cache/cache-control.ts";
import { namesMissingInVary } from "../../cache/cache-headers.ts";
import { withDefaultHeaders } from "../../thrown-responses.ts";

/** The headers that the app set on c go underneath; Set-Cookie is added. */
export function withContextHeaders(c: Context, response: Response): Response {
  return c.newResponse(response.body, response);
}

/** Only the cookies that the app set on c: its other headers were for the page, and could let a cache store this response. */
export function withContextCookies(c: Context, response: Response): Response {
  return withDefaultHeaders(
    response,
    c.newResponse(null).headers.getSetCookie().map((cookie) => ["Set-Cookie", cookie]),
  );
}

/** What says how long the page may be kept, or which version of it this is. */
const HEADERS_ABOUT_THE_PAGE = [...SHARED_CACHE_CONTROL_HEADERS, "expires", "etag", "last-modified"];

/**
 * For a response that replaces the page. After a middleware such as cors(), Hono copies the headers of c.res over it:
 * then only those that are not about the page may be left there, and none that this response has itself.
 */
export function asReplacementOfPage(c: Context, response: Response): Response {
  const contextVary = c.newResponse(null).headers.get("vary");
  const responseVary = response.headers.get("vary");
  for (const name of [...HEADERS_ABOUT_THE_PAGE, "set-cookie", ...response.headers.keys()]) c.header(name, undefined);
  const responseVaryNames = responseVary?.split(",").map((name) => name.trim()) ?? [];
  const missingNames = responseVaryNames.filter((name) => namesMissingInVary([name.toLowerCase()], contextVary).length);
  const vary = [contextVary, ...missingNames].filter(Boolean).join(", ");
  if (vary) c.header("Vary", vary);
  return response;
}

/**
 * Hono copies the headers of the previous response over one that you assign to c.res. This response has them already.
 */
export function replaceResponse(c: Context, response: Response) {
  c.res = undefined;
  c.res = response;
}
