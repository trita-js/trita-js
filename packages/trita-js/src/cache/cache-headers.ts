import { getCurrentRequestScope, type CacheReport } from "../request-scope.ts";
import { formatCacheControl, type CacheControlDirectives } from "./cache-control.ts";
import { getStoresOfAllCaches } from "./fail-safe-store.ts";
import { LONGEST_LIFETIME_SECONDS } from "./tagged-store.ts";

/** What this request reported about caching: tags, lifetime and the request headers it read. A read-only copy. */
export interface CacheReportSnapshot {
  /** Whether the data allows a shared cache to store the response. Says nothing about its status or Set-Cookie. */
  readonly isCacheable: boolean;
  /** reportCachePrivate() was called. */
  readonly isPrivate: boolean;
  /** reportCacheNoStore() was called, or a streamed part failed. Wins over private. */
  readonly isNoStore: boolean;
  /** The shortest that was reported; undefined without a report. Infinity: until you call invalidateTags(). */
  readonly maxAgeSeconds: number | undefined;
  /** The shortest that was reported; 0 when any report had none. */
  readonly staleWhileRevalidateSeconds: number;
  readonly tags: readonly string[];
  /** The request headers the response depends on, in lowercase. */
  readonly vary: readonly string[];
  /** false: the page streams, so parts of it may still report. */
  readonly isComplete: boolean;
}

/** Without the body: that can be read only once, and has to reach the visitor. */
export type ResponseWithoutBody = Omit<Response, keyof Body | "clone">;

/**
 * Sets the cache headers of a response, from the report. It gets the response that goes out,
 * with the headers so far.
 *
 *   setCacheHeaders: (report, response) => {
 *     setDefaultCacheHeaders(report, response);
 *     response.headers.set("Cache-Tag", report.tags.join(","));
 *   }
 */
export type SetCacheHeaders = (report: CacheReportSnapshot, response: ResponseWithoutBody) => void | Promise<void>;

/**
 * The Cache-Control for a shared cache (public, max-age=0, s-maxage), or a private one when the report does not allow
 * that. The browser always asks again, because invalidateTags() does not reach it.
 *
 *   formatCacheControl({ ...cacheControlFromReport(report), "stale-if-error": 86400 });
 */
export function cacheControlFromReport(report: CacheReportSnapshot): CacheControlDirectives {
  if (report.isPrivate && !report.isNoStore) return { private: true, "no-cache": true };
  const sharedMaxAgeSeconds = Math.floor(Math.min(report.maxAgeSeconds ?? 0, LONGEST_LIFETIME_SECONDS));
  // Not complete: a streamed part may still shorten the lifetime or report no-store.
  if (!report.isCacheable || !report.isComplete || sharedMaxAgeSeconds <= 0) return { private: true, "no-store": true };
  const staleWhileRevalidateSeconds = Math.floor(Math.min(report.staleWhileRevalidateSeconds, LONGEST_LIFETIME_SECONDS));
  return {
    public: true,
    "max-age": 0,
    "s-maxage": sharedMaxAgeSeconds,
    ...(staleWhileRevalidateSeconds > 0 && { "stale-while-revalidate": staleWhileRevalidateSeconds }),
  };
}

export function namesMissingInVary(names: Iterable<string>, vary: string | null | undefined): string[] {
  const presentNames = new Set((vary ?? "").split(",").map((name) => name.trim().toLowerCase()));
  if (presentNames.has("*")) return [];
  return [...names].filter((name) => !presentNames.has(name));
}

export const headerNameInTitleCase = (lowercaseName: string) =>
  lowercaseName.replace(/(^|-)([a-z])/g, (_, dash: string, letter: string) => dash + letter.toUpperCase());

/** The reported request headers as a Vary value, after the names of an existing Vary; undefined without any. */
export function varyFromReport(report: CacheReportSnapshot, existingVary: string | null): string | undefined {
  const missingNames = namesMissingInVary(report.vary, existingVary).map(headerNameInTitleCase);
  return [existingVary, ...missingNames].filter(Boolean).join(", ") || undefined;
}

/**
 * What Trita.js does without a setCacheHeaders of your own: a Cache-Control that is already there stays, and Vary gets
 * the names that are missing. Call it in your own, to only add something.
 */
export function setDefaultCacheHeaders(report: CacheReportSnapshot, { headers }: ResponseWithoutBody): void {
  if (!headers.has("cache-control")) headers.set("cache-control", formatCacheControl(cacheControlFromReport(report)));
  const vary = varyFromReport(report, headers.get("vary"));
  if (vary) headers.set("vary", vary);
}

/** Without the check for invalidated tags: see checkedSnapshotOf(). */
export function snapshotOf(report: CacheReport, { isComplete }: { isComplete: boolean }): CacheReportSnapshot {
  const maxAgeSeconds = report.maxAgeSeconds;
  return Object.freeze({
    isCacheable:
      !report.isNoStore &&
      !report.isPrivate &&
      !report.hasDataFromUnreachableStore &&
      maxAgeSeconds !== undefined &&
      maxAgeSeconds > 0,
    isPrivate: !!report.isPrivate,
    isNoStore: !!report.isNoStore,
    maxAgeSeconds,
    staleWhileRevalidateSeconds: report.staleWhileRevalidateSeconds ?? 0,
    tags: Object.freeze([...report.tags]),
    vary: Object.freeze([...report.vary]),
    isComplete,
  });
}

/**
 * What was reported in this request so far; undefined outside the request scope. Before renderHtmlResponse() it is empty,
 * because the reports come in while the page renders.
 */
export function getCacheReport(): CacheReportSnapshot | undefined {
  const report = getCurrentRequestScope()?.cacheReport;
  return report && snapshotOf(report, { isComplete: false });
}

/**
 * checkedSnapshotOf() looks for tags that were invalidated since. Wait for it before the render: otherwise an
 * invalidation before the store tells the time, but after the page read its data, is missed.
 */
export async function noteRenderStart(): Promise<void> {
  const report = getCurrentRequestScope()?.cacheReport;
  if (!report || report.renderStartTimesByStore) return;
  report.renderStartTimesByStore = new Map(
    await Promise.all(getStoresOfAllCaches().map(async (store) => [store, await store.currentTimeMilliseconds()] as const)),
  );
}

/** Not cacheable either when a tag was invalidated since the render started, or since the oldest data was read. */
export async function checkedSnapshotOf(report: CacheReport, options: { isComplete: boolean }): Promise<CacheReportSnapshot> {
  const snapshot = snapshotOf(report, options);
  if (!snapshot.isCacheable || !snapshot.tags.length) return snapshot;
  const renderStartTimesByStore = report.renderStartTimesByStore ?? new Map();
  for (const store of new Set([...renderStartTimesByStore.keys(), ...report.dataStores])) {
    // The store was unreachable when the render started: an invalidateTags() in it failed too.
    if (renderStartTimesByStore.has(store) && renderStartTimesByStore.get(store) === undefined) continue;
    // The time of the oldest data is on the clock of the store it came from.
    const sinceMilliseconds = Math.min(
      renderStartTimesByStore.get(store) ?? Infinity,
      report.dataStores.has(store) ? (report.oldestDataTimeMilliseconds ?? Infinity) : Infinity,
    );
    if (sinceMilliseconds === Infinity) continue;
    if (await store.wasAnyTagInvalidatedSince([...snapshot.tags], sinceMilliseconds)) {
      return Object.freeze({ ...snapshot, isCacheable: false });
    }
  }
  return snapshot;
}
