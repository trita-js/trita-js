import { deserialize, serialize } from "node:v8";
import { createArgumentsKey } from "../arguments-key.ts";
import { buildId } from "../build-id.ts";
import {
  addCacheTags,
  createEmptyCacheReport,
  getCurrentRequestScope,
  lowerLifetime,
  noteDataTime,
  runWithOwnCacheReport,
} from "../request-scope.ts";
import { requireArray } from "../require-array.ts";
import { failSafeStore, storesOfAllCaches, withTimeout } from "./fail-safe-store.ts";
import { createMemoryStore } from "./memory-store.ts";
import type { CacheStore } from "./store.ts";
import { createTaggedStore, type CacheHit } from "./tagged-store.ts";

export interface CacheResultOptions<Arguments extends unknown[]> {
  /** The name of this data in the store: the key is keyPrefix plus the arguments. The same name is the same data. */
  keyPrefix: string;
  /** Tags you know in advance. Those that load reports with addCacheTags() are added. */
  tags?: readonly string[] | ((...args: Arguments) => readonly string[]);
}

export interface CreateCacheOptions {
  /** Where the results are kept. Default createMemoryStore(). */
  store?: CacheStore;
  /** The start of every key. Default the build id. */
  version?: string;
  /** How long reading or writing data may take; after that the request continues without the cache. Default 500. */
  readWriteTimeoutMilliseconds?: number;
  /** How long invalidateTags() may take; after that it throws. Default 5000: there is nothing to continue with. */
  invalidateTagsTimeoutMilliseconds?: number;
}

interface StoredData {
  value: unknown;
  staleWhileRevalidateSeconds: number;
}

interface LoadedItem {
  /** item.value is a serialized StoredData. */
  item: CacheHit;
  isNoStore?: boolean;
  isPrivate?: boolean;
  /** On the clock of the store: when the hit was read, or when the load started. Undefined: store unreachable. */
  dataTimeMilliseconds?: number;
}

function refuseInKey(value: unknown, keyPrefix: string): never {
  const name = typeof value === "object" ? (value?.constructor?.name ?? "object") : typeof value;
  throw new TypeError(
    `[trita] cacheResult() with keyPrefix "${keyPrefix}": an argument is or contains a value that cannot be in the key (${name}). ` +
      `Pass text, numbers, dates, arrays or plain objects, such as url.href or searchParams.toString().`,
  );
}

function serializeData(data: StoredData, keyPrefix: string): Uint8Array {
  try {
    return serialize(data);
  } catch (error) {
    throw new TypeError(
      `[trita] cacheResult() with keyPrefix "${keyPrefix}": the result cannot be stored (${(error as Error).message}). ` +
        `Return data, without functions or symbols, and so without React elements.`,
    );
  }
}

export interface ResultCache {
  /**
   * Stores the result of load between requests, shared by every visitor: never for data that depends on who is
   * looking. Without limitCacheLifetime() in load, nothing is stored. The arguments are in the key, so they are text,
   * numbers, dates, arrays or plain objects. Every call returns a copy of the data, which keeps a Date and a Map, but
   * makes a plain object of the instance of a class. No data is kept longer than 365 days. Throws inside another
   * cacheResult().
   *
   *   export const cms = memoizePerRequest(cacheResult(async (path: string) => {
   *     const response = await fetch(CMS_URL + path);
   *     addCacheTags(["cms"]);
   *     limitCacheLifetime({ maxAgeSeconds: 3600 });
   *     return response.json();
   *   }, { keyPrefix: "cms" }));
   */
  cacheResult: <Arguments extends unknown[], Result>(
    load: (...args: Arguments) => Result | Promise<Result>,
    options: CacheResultOptions<Arguments>,
  ) => (...args: Arguments) => Promise<Awaited<Result>>;
  /** Expires all data with one of these tags. Throws if that fails. */
  invalidateTags: (tags: readonly string[]) => Promise<void>;
}

/**
 * Creates a cache for data, with a store of its own.
 *
 *   export const cache = createCache({ store: createMemoryStore() });
 *   export const { cacheResult, invalidateTags } = cache;
 */
export function createCache({
  store: ownStore = createMemoryStore(),
  version = buildId,
  readWriteTimeoutMilliseconds = 500,
  invalidateTagsTimeoutMilliseconds = 5000,
}: CreateCacheOptions = {}): ResultCache {
  const taggedStore = createTaggedStore(ownStore);
  const store = failSafeStore(taggedStore, readWriteTimeoutMilliseconds);
  storesOfAllCaches.add(store);

  /** Per process: with three servers the same data can still be fetched three times at once. */
  const pendingMissesByKey = new Map<string, Promise<LoadedItem>>();

  function cacheResult<Arguments extends unknown[], Result>(
    load: (...args: Arguments) => Result | Promise<Result>,
    options: CacheResultOptions<Arguments>,
  ): (...args: Arguments) => Promise<Awaited<Result>> {
    return async (...args: Arguments): Promise<Awaited<Result>> => {
      if (getCurrentRequestScope()?.isInsideCacheResult) {
        throw new Error(
          `[trita] cacheResult() with keyPrefix "${options.keyPrefix}" inside another cacheResult(): cached data is not nested, ` +
            `because with two caches the outer data would outlive an invalidateTags() of the inner data. Cache one of the two.`,
        );
      }
      const key = `${version}:data:${options.keyPrefix}:${createArgumentsKey(args, (value) => refuseInKey(value, options.keyPrefix))}`;
      let loaded: LoadedItem | undefined;
      let firstReadTimeMilliseconds: number | undefined;
      while (!loaded) {
        const storeRead = await store.get(key);
        firstReadTimeMilliseconds ??= storeRead.storeTimeMilliseconds;
        if (storeRead.hit) {
          loaded = { item: storeRead.hit, dataTimeMilliseconds: storeRead.storeTimeMilliseconds };
        } else {
          let pendingMiss = pendingMissesByKey.get(key);
          const isJoined = pendingMiss !== undefined;
          if (!pendingMiss) {
            pendingMiss = (async (): Promise<LoadedItem> => {
              const cacheReport = createEmptyCacheReport();
              const knownTags = typeof options.tags === "function" ? options.tags(...args) : (options.tags ?? []);
              for (const tag of knownTags) if (tag) cacheReport.tags.add(tag);
              const value = await runWithOwnCacheReport(cacheReport, () => load(...args));
              // Nothing reported: do not store.
              const maxAgeSeconds = cacheReport.isNoStore || cacheReport.isPrivate ? 0 : (cacheReport.maxAgeSeconds ?? 0);
              const storedData: StoredData = { value, staleWhileRevalidateSeconds: cacheReport.staleWhileRevalidateSeconds ?? 0 };
              const item: CacheHit = { value: serializeData(storedData, options.keyPrefix), tags: [...cacheReport.tags], remainingSeconds: maxAgeSeconds };
              // Undefined: the store was unreachable.
              if (maxAgeSeconds > 0 && storeRead.storeTimeMilliseconds !== undefined) {
                await store.set(key, item, maxAgeSeconds, storeRead.storeTimeMilliseconds);
              }
              return {
                item,
                isNoStore: cacheReport.isNoStore,
                isPrivate: cacheReport.isPrivate,
                dataTimeMilliseconds: storeRead.storeTimeMilliseconds,
              };
            })();
            pendingMissesByKey.set(key, pendingMiss);
            pendingMiss.then(
              () => pendingMissesByKey.delete(key),
              () => pendingMissesByKey.delete(key),
            );
          }
          const result = await pendingMiss;
          // A joined load that started before this call may have missed an invalidation from before this call.
          const isOutdated =
            isJoined &&
            firstReadTimeMilliseconds !== undefined &&
            result.dataTimeMilliseconds !== undefined &&
            result.dataTimeMilliseconds <= firstReadTimeMilliseconds &&
            (await store.wasAnyTagInvalidatedSince(result.item.tags, result.dataTimeMilliseconds));
          if (!isOutdated) loaded = result;
        }
      }
      // Always a copy, also for the request that loaded it: the data is then the same as on a hit.
      const storedData = deserialize(loaded.item.value) as StoredData;
      addCacheTags(loaded.item.tags);
      const scope = getCurrentRequestScope();
      if (scope) {
        lowerLifetime(scope.cacheReport, {
          maxAgeSeconds: loaded.item.remainingSeconds,
          staleWhileRevalidateSeconds: storedData.staleWhileRevalidateSeconds,
        });
      }
      // A joined load may have started before this request.
      if (scope && loaded.dataTimeMilliseconds !== undefined) noteDataTime(scope.cacheReport, loaded.dataTimeMilliseconds);
      // Without a store time, invalidated tags cannot be checked.
      if (scope) {
        scope.cacheReport.dataStores.add(store);
        if (loaded.dataTimeMilliseconds === undefined) scope.cacheReport.hasDataFromUnreachableStore = true;
      }
      if (loaded.isNoStore && scope) scope.cacheReport.isNoStore = true;
      if (loaded.isPrivate && scope) scope.cacheReport.isPrivate = true;
      return storedData.value as Awaited<Result>;
    };
  }

  async function invalidateTags(tags: readonly string[]): Promise<void> {
    requireArray(tags, "invalidateTags");
    // Sorted: two invalidations at once that write rows in another order can lock each other out in a database.
    const uniqueTags = [...new Set(tags)].filter(Boolean).sort();
    if (!uniqueTags.length) return;
    // Not the fail-safe store: the caller must notice an invalidation that failed.
    await withTimeout(taggedStore.invalidateTags(uniqueTags), invalidateTagsTimeoutMilliseconds, "invalidateTags");
  }

  return { cacheResult, invalidateTags };
}
