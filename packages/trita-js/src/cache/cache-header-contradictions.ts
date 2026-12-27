import { getCurrentRequestScope, type CacheReport, type RequestScope } from "../request-scope.ts";
import { isPrivateOrNoStore, mayAnySharedCacheStore, parseCacheControl, SHARED_CACHE_CONTROL_HEADERS } from "./cache-control.ts";
import { headerNameInTitleCase, namesMissingInVary, type CacheReportSnapshot } from "./cache-headers.ts";

const reportedContradictions = new Set<string>();

function warnOnce(message: string): void {
  if (reportedContradictions.has(message)) return;
  reportedContradictions.add(message);
  console.warn(message);
}

function longestSharedLifetimeSeconds(headers: Headers): number {
  return Math.max(
    0,
    ...SHARED_CACHE_CONTROL_HEADERS.filter((name) => headers.has(name)).map((name) => {
      const directives = parseCacheControl(headers.get(name));
      return isPrivateOrNoStore(directives) ? 0 : (directives["s-maxage"] ?? directives["max-age"] ?? 0);
    }),
  );
}

/** In dev: warns once when the headers let a shared cache store a response that the report does not allow. */
export function reportCacheHeaderContradictions(cacheReport: CacheReport, report: CacheReportSnapshot, headers: Headers): void {
  if (!import.meta.env?.DEV || !mayAnySharedCacheStore(headers)) return;
  const fields = SHARED_CACHE_CONTROL_HEADERS.filter((name) => headers.has(name)).map((name) => `${headerNameInTitleCase(name)}: ${headers.get(name)}`).join("; ");
  // Nothing reported is no objection: then the headers decide.
  if (cacheReport.isNoStore || cacheReport.isPrivate || (report.maxAgeSeconds !== undefined && !report.isCacheable)) {
    warnOnce(`[trita] ${fields} lets a shared cache store this response, but its data does not allow it (reportCacheNoStore(), reportCachePrivate(), an error in a streamed part, maxAgeSeconds 0, an unreachable store, or a tag invalidated since the data was read).`);
  } else if (report.maxAgeSeconds !== undefined && longestSharedLifetimeSeconds(headers) > report.maxAgeSeconds) {
    warnOnce(`[trita] ${fields} lets a shared cache keep this response longer than its data allows (limitCacheLifetime(), or the remaining time of data from cacheResult()).`);
  }
  // The policy itself too: csp() puts its header on the response after this.
  const cspTexts = [
    headers.get("content-security-policy"),
    headers.get("content-security-policy-report-only"),
    ...Object.values(getCurrentRequestScope()?.csp ?? {}).flat(),
  ];
  if (cspTexts.some((text) => text?.toLowerCase().includes("'nonce-"))) {
    warnOnce(`[trita] ${fields} lets a shared cache store a page with a nonce in its Content Security Policy: every visitor would get the same nonce.`);
  }
  const missingNames = namesMissingInVary(cacheReport.vary, headers.get("vary"));
  if (missingNames.length) {
    warnOnce(
      `[trita] ${fields} lets a shared cache store this response, but Vary misses ${missingNames.map(headerNameInTitleCase).join(", ")}, which it depends on: ` +
        `a cache would give the first variant to everyone. Append report.vary to its Vary, or read the header with { reportVary: false } if you vary on something else.`,
    );
  }
}

/** In dev: warns once per path when the app reported private or no-store, and nothing makes a Cache-Control of that. */
export function warnAboutCacheReportWithoutHeader(scope: RequestScope, headers: Headers): void {
  const { cacheReport, request } = scope;
  if (!import.meta.env?.DEV || headers.has("cache-control") || !(cacheReport.isNoStore || cacheReport.isPrivate)) return;
  // false: the handler threw under httpCacheHeaders(), and this is its error page.
  if (scope.isUnderHttpCacheHeaders !== undefined) return;
  // httpCacheHeaders() leaves another method alone too.
  if (!request || (request.method !== "GET" && request.method !== "HEAD")) return;
  warnOnce(
    `[trita] ${new URL(request.url).pathname}: ${cacheReport.isNoStore ? "reportCacheNoStore()" : "reportCachePrivate()"} without httpCacheHeaders(): ` +
      `the response gets no Cache-Control, so a cache may keep it for a default time. Add httpCacheHeaders() to this route ` +
      `(with the fetch handler: withHttpCacheHeaders()), or set Cache-Control in the handler.`,
  );
}
