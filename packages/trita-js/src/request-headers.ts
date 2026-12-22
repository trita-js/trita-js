import { cookiesOf } from "./cookie-header.ts";
import { getCurrentRequestScope } from "./request-scope.ts";
import { headerNameInTitleCase } from "./cache/cache-headers.ts";
import { findResponseCookie } from "./response-cookies.ts";
import { requireArray } from "./require-array.ts";

/** The host is part of the URL. */
const HEADERS_IN_EVERY_CACHE_KEY = new Set(["host"]);

export interface RequestReadOptions {
  /** false: leave the header out of Vary, for a response that you vary yourself. Default true. */
  reportVary?: boolean;
}

/** The request, to read something from that is not in the key of cached data. */
export function requireRequestForReading(functionName: string): Request {
  const scope = getCurrentRequestScope();
  if (scope?.isInsideCacheResult) {
    throw new Error(
      `[trita] ${functionName} inside cacheResult(): what it gives is not in the key of the data. Read it outside cacheResult() and pass what you need as an argument.`,
    );
  }
  if (!scope?.request) throw new Error(`[trita] ${functionName}: only inside the request scope (with Hono: app.use(requestScope())).`);
  return scope.request;
}

const headerNamesWarnedAboutAfterSending = new Set<string>();

function reportVary(name: string, functionName = `getRequestHeader("${name}")`): void {
  const scope = getCurrentRequestScope();
  const lowercaseName = name.toLowerCase();
  if (!scope || HEADERS_IN_EVERY_CACHE_KEY.has(lowercaseName) || scope.cacheReport.vary.has(lowercaseName)) return;
  scope.cacheReport.vary.add(lowercaseName);
  if (scope.areStreamedPageHeadersSent && import.meta.env?.DEV && !headerNamesWarnedAboutAfterSending.has(lowercaseName)) {
    headerNamesWarnedAboutAfterSending.add(lowercaseName);
    console.warn(
      `[trita] ${functionName} inside <Suspense> of a streamed page: its headers were already sent, so Vary: ${headerNameInTitleCase(lowercaseName)} ` +
        `can no longer be in them, for no cache. Read it in the shell (outside <Suspense>).`,
    );
  }
}

/**
 * A header of the request, which is also reported for Vary, so that a cache keeps a response per value. Read it
 * outside <Suspense>: the headers of a page that streams go out before its parts. Throws inside cacheResult().
 *
 *   const language = getRequestHeader("accept-language")?.startsWith("nl") ? "nl" : "en";
 */
export function getRequestHeader(name: string, options: RequestReadOptions = {}): string | null {
  if (name.toLowerCase() === "cookie") {
    throw new Error(`[trita] getRequestHeader("${name}"): use getRequestCookie(name) for the cookie you need.`);
  }
  const request = requireRequestForReading(`getRequestHeader("${name}")`);
  if (options.reportVary !== false) reportVary(name);
  return request.headers.get(name);
}

/** Without quotes (RFC 6265, 4.1.1), and decoded where that is valid. */
function cookieValueOf(pair: string): string {
  const separator = pair.indexOf("=");
  if (separator === -1) return "";
  const value = pair.slice(separator + 1).trim().replace(/^"(.*)"$/, "$1");
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * The value of a cookie, which is also reported for Vary. A shared cache then keeps a response per Cookie header, so
 * in practice per visitor. After setResponseCookie() it is the new value. Throws inside cacheResult().
 *
 *   const theme = getRequestCookie("theme") === "dark" ? "dark" : "light";
 */
export function getRequestCookie(name: string, options: RequestReadOptions = {}): string | null {
  const functionName = `getRequestCookie("${name}")`;
  const request = requireRequestForReading(functionName);
  if (options.reportVary !== false) reportVary("cookie", functionName);
  const responseCookie = findResponseCookie(name);
  if (responseCookie) return responseCookie.value;
  const cookie = cookiesOf(request.headers.get("cookie")).find((candidate) => candidate.name === name);
  return cookie ? cookieValueOf(cookie.pair) : null;
}

/**
 * Reports request headers for Vary that something else read, such as an auth library.
 *
 *   addVaryHeaders(["authorization"]);
 */
export function addVaryHeaders(names: readonly string[]): void {
  requireArray(names, "addVaryHeaders");
  const scope = getCurrentRequestScope();
  if (!scope) return;
  if (scope.isInsideCacheResult) {
    throw new Error(
      `[trita] addVaryHeaders([${names.map((name) => `"${name}"`).join(", ")}]) inside cacheResult(): the header is then not in the key of the data. ` +
        `Read it outside cacheResult() and pass what you need as an argument.`,
    );
  }
  for (const name of names) reportVary(name, "addVaryHeaders()");
}
