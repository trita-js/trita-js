import { getCurrentRequestScope } from "../request-scope.ts";
import { isPrivateOrNoStore, mayAnySharedCacheStore, parseCacheControl } from "./cache-control.ts";
import {
  checkedSnapshotOf,
  noteRenderStart,
  snapshotOf,
  setDefaultCacheHeaders,
  type CacheReportSnapshot,
  type SetCacheHeaders,
} from "./cache-headers.ts";
import { reportCacheHeaderContradictions } from "./cache-header-contradictions.ts";

export interface HttpCacheHeadersOptions {
  /** Default: a Cache-Control of the app stays, and Vary gets the reported names. */
  setCacheHeaders?: SetCacheHeaders;
}

export interface HttpCacheHeadersInProgress {
  /** Reads a response that a shared cache may store completely: only then are its tags and lifetime known. */
  complete(response: Response): Promise<Response>;
  /** The handler threw: what renders after it, such as the error page, sets its own Vary again. */
  abandon(): void;
}

/** Heuristically cacheable (RFC 9110, 15.1), without 206: Trita.js has no ranges. */
const CACHEABLE_STATUSES = new Set([200, 203, 204, 300, 301, 308, 404, 405, 410, 414, 501]);

/**
 * For an adapter: the cache headers of a response, from what its data reported. Call it inside the request scope,
 * before the render.
 */
export async function startHttpCacheHeaders(options: HttpCacheHeadersOptions = {}): Promise<HttpCacheHeadersInProgress> {
  const scope = getCurrentRequestScope();
  if (!scope?.request) throw new Error("[trita] httpCacheHeaders() only works inside the request scope: add the request scope before it.");
  const setCacheHeaders = options.setCacheHeaders ?? setDefaultCacheHeaders;
  // The whole response is read below anyway, so the page does not have to stream.
  scope.isUnderHttpCacheHeaders = true;
  await noteRenderStart();

  return {
    abandon() {
      scope.isUnderHttpCacheHeaders = false;
    },
    async complete(response) {
      const { cacheReport } = scope;
      const responseWith = async (body: BodyInit | null, report: CacheReportSnapshot, options: { isCacheable: boolean }) => {
        // A new one, because the headers of a redirect or of a fetch() cannot be changed. Not new Response(body, response):
        // in the Response of @hono/node-server that can lose a changed header.
        const { status, statusText, headers } = response;
        const newResponse = new Response(body, { status, statusText, headers });
        await setCacheHeaders({ ...report, ...options }, newResponse);
        reportCacheHeaderContradictions(cacheReport, report, newResponse.headers);
        return newResponse;
      };
      const isKeptPrivateByApp =
        isPrivateOrNoStore(parseCacheControl(response.headers.get("cache-control"))) && !mayAnySharedCacheStore(response.headers);
      const isResponseShareable = CACHEABLE_STATUSES.has(response.status) && !response.headers.has("set-cookie") && !isKeptPrivateByApp;
      // Not for a shared cache, so it is not read here: it may be large, or never end. A page that may be cached has
      // rendered completely by now, so its lifetime is known.
      if (!isResponseShareable || cacheReport.isNoStore || cacheReport.isPrivate || !cacheReport.maxAgeSeconds) {
        // A page that streams still has parts that may report.
        const report = snapshotOf(cacheReport, { isComplete: !scope.areStreamedPageHeadersSent });
        return responseWith(response.body, report, { isCacheable: false });
      }

      // Only now are the tags and the lifetime known, also those of streamed parts. A 204 may not have an empty body.
      const body = response.body && (await response.arrayBuffer());
      const report = await checkedSnapshotOf(cacheReport, { isComplete: true });
      return responseWith(body, report, { isCacheable: report.isCacheable });
    },
  };
}
