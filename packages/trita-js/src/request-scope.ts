import { AsyncLocalStorage } from "node:async_hooks";
import { reportMisconfiguration } from "./misconfiguration.ts";
import type { ReactFormState } from "react-dom/client";
import type { Csp, CspDirectiveForSrc } from "./csp.ts";
import type { ResponseCookie } from "./response-cookies.ts";
import type { FailSafeStore } from "./cache/fail-safe-store.ts";
import { requireArray } from "./require-array.ts";

export interface CacheReport {
  tags: Set<string>;
  /** The shortest that was reported; undefined without a report. */
  maxAgeSeconds?: number;
  /** The same, but a report without one counts as 0: a page may only be sent expired if all its data allows it. */
  staleWhileRevalidateSeconds?: number;
  /** Also not by the browser. */
  isNoStore?: boolean;
  /** The browser may keep it. */
  isPrivate?: boolean;
  /** In lowercase. */
  vary: Set<string>;
  /** On the clock of the store. Data can be older than the render, so invalidated tags are checked from here. */
  oldestDataTimeMilliseconds?: number;
  dataStores: Set<FailSafeStore>;
  /** Then invalidated tags could not be checked. */
  hasDataFromUnreachableStore?: boolean;
  /** Undefined for a store that was unreachable. */
  renderStartTimesByStore?: Map<FailSafeStore, number | undefined>;
}

/** Travels along with all async code of one request. */
export interface RequestScope {
  /** Per function, per key of the arguments. */
  memoizedResults: Map<object, Map<string, Promise<unknown>>>;
  /** For arguments that only their identity can tell apart, such as a Request. */
  numbersByArgument: Map<unknown, number>;
  /** Undefined inside cacheResult(). */
  request?: Request;
  cacheReport: CacheReport;
  /** The URL and the headers of the request are not in the key of the data. */
  isInsideCacheResult?: boolean;
  serverFunctionsPath?: string;
  /** For useActionState, after a form without JavaScript. */
  formState?: ReactFormState;
  /** For getServerFunctionResult(). */
  serverFunctionResult?: { serverFunctionId: string | undefined; result: unknown };
  isInServerFunction?: boolean;
  /** What setResponseCookie() set, per name, domain and path. */
  responseCookies?: Map<string, ResponseCookie>;
  csp?: Csp;
  /** The header as one csp() wrote it, for another around it: in dev it does not have the name of a real policy. */
  cspReportedInDev?: string;
  /** What addCspHashOfText() and addCspSrc() added. */
  cspSourcesOfThisPage: Map<CspDirectiveForSrc, Set<string>>;
  /** Then httpCacheHeaders() sets the cache headers, Vary included. false: the handler threw under it. */
  isUnderHttpCacheHeaders?: boolean;
  /** What is reported after this no longer reaches them. */
  areStreamedPageHeadersSent?: boolean;
}

export const createEmptyCacheReport = (): CacheReport => ({
  tags: new Set(),
  vary: new Set(),
  dataStores: new Set(),
});

const requestScopeStorage = new AsyncLocalStorage<RequestScope>();

/**
 * Put it around everything that happens for one request: memoizePerRequest(), getRequestUrl(), the cache and server
 * functions need it.
 */
export function runInRequestScope<Result>(request: Request | undefined, work: () => Result): Result {
  if (requestScopeStorage.getStore()) {
    reportMisconfiguration(
      "[trita] A second request scope inside the first: everything the first one collected (the Content Security Policy, cache tags, " +
        "Vary) is lost for the work inside it. Start the request scope once per request (requestScope() once, not again in a sub-app).",
    );
  }
  return requestScopeStorage.run(
    { memoizedResults: new Map(), numbersByArgument: new Map(), request, cacheReport: createEmptyCacheReport(), cspSourcesOfThisPage: new Map() },
    work,
  );
}

export function getCurrentRequestScope(): RequestScope | undefined {
  return requestScopeStorage.getStore();
}

/** The result is shared with other requests, so work gets nothing of the request that starts it. */
export function runWithOwnCacheReport<Result>(cacheReport: CacheReport, work: () => Result): Result {
  const parentScope = requestScopeStorage.getStore();
  return requestScopeStorage.run(
    {
      memoizedResults: new Map(),
      numbersByArgument: new Map(),
      request: undefined,
      serverFunctionsPath: parentScope?.serverFunctionsPath,
      cacheReport,
      // On a hit work does not run, so addCspHashOfText() and addCspSrc() throw in here.
      cspSourcesOfThisPage: new Map(),
      isInsideCacheResult: true,
    },
    work,
  );
}

/**
 * Inside cacheResult(): tags the data, so that invalidateTags() with one of these tags expires it. The page gets those tags
 * too, for a cache in front of the app that can purge by tag. invalidateTags() does not reach that cache.
 */
export function addCacheTags(tags: readonly string[]): void {
  requireArray(tags, "addCacheTags");
  const scope = requestScopeStorage.getStore();
  if (!scope) return;
  for (const tag of tags) if (tag) scope.cacheReport.tags.add(tag);
}

export interface CacheLifetime {
  /** 0: do not store. Infinity: until you call invalidateTags(). */
  maxAgeSeconds: number;
  /** How much longer it may be shown while the page renders again. Default 0. */
  staleWhileRevalidateSeconds?: number;
}

const nonNegativeSeconds = (seconds: number) => (Number.isNaN(seconds) || seconds < 0 ? 0 : seconds);

export function lowerLifetime(cacheReport: CacheReport, lifetime: CacheLifetime): void {
  cacheReport.maxAgeSeconds = Math.min(cacheReport.maxAgeSeconds ?? Infinity, nonNegativeSeconds(lifetime.maxAgeSeconds));
  cacheReport.staleWhileRevalidateSeconds = Math.min(
    cacheReport.staleWhileRevalidateSeconds ?? Infinity,
    nonNegativeSeconds(lifetime.staleWhileRevalidateSeconds ?? 0),
  );
}

/**
 * Limits how long the data you just fetched may be kept. Of several reports the shortest wins, and without one
 * nothing is stored.
 *
 *   limitCacheLifetime({ maxAgeSeconds: 3600 });
 *   limitCacheLifetime({ maxAgeSeconds: Infinity }); // until you call invalidateTags()
 */
export function limitCacheLifetime(lifetime: CacheLifetime): void {
  const scope = requestScopeStorage.getStore();
  if (scope) lowerLifetime(scope.cacheReport, lifetime);
}

export function noteDataTime(cacheReport: CacheReport, storeTimeMilliseconds: number): void {
  if (cacheReport.oldestDataTimeMilliseconds === undefined || storeTimeMilliseconds < cacheReport.oldestDataTimeMilliseconds) {
    cacheReport.oldestDataTimeMilliseconds = storeTimeMilliseconds;
  }
}

/**
 * Nothing may store this response, also not the browser: for a one-time token, or data that must not come back with
 * the back button. For a page that is only personal, use reportCachePrivate().
 */
export function reportCacheNoStore(): void {
  const scope = requestScopeStorage.getStore();
  if (!scope) return;
  const { cacheReport } = scope;
  if (import.meta.env?.DEV && scope.isUnderHttpCacheHeaders && scope.areStreamedPageHeadersSent && cacheReport.isPrivate && !cacheReport.isNoStore) {
    console.warn(
      "[trita] reportCacheNoStore() inside <Suspense> of a streamed page: its headers were already sent, so the browser may keep the page " +
        "(private, no-cache). Call it before the page renders, or in the shell (outside <Suspense>).",
    );
  }
  cacheReport.isNoStore = true;
}

/**
 * This response is personal: no shared cache may store it. The browser may, and then asks again every time.
 * reportCacheNoStore() wins when both are called.
 */
export function reportCachePrivate(): void {
  const scope = requestScopeStorage.getStore();
  if (scope) scope.cacheReport.isPrivate = true;
}

/** Such a page renders completely, so that httpCacheHeaders() can make its headers from the whole report. */
export function isPageForSharedCache(scope: RequestScope): boolean {
  return !!scope.isUnderHttpCacheHeaders && !scope.cacheReport.isNoStore && !scope.cacheReport.isPrivate;
}
