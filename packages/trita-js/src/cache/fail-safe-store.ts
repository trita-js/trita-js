import type { CacheHit, CacheItem, TaggedStore } from "./tagged-store.ts";

export function withTimeout<Result>(promise: Promise<Result>, timeoutMilliseconds: number, operationName: string): Promise<Result> {
  let timer: ReturnType<typeof setTimeout>;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`store: ${operationName} took longer than ${timeoutMilliseconds} ms`)),
      timeoutMilliseconds,
    );
  });
  return Promise.race([promise, timedOut]).finally(() => clearTimeout(timer));
}

const lastWarningTimeByOperation = new Map<string, number>();
function warnAtMostEveryTenSeconds(operationName: string, error: unknown) {
  const now = Date.now();
  if (now - (lastWarningTimeByOperation.get(operationName) ?? 0) < 10_000) return;
  lastWarningTimeByOperation.set(operationName, now);
  console.warn(`[trita] cache: ${operationName} failed, continuing without the cache:`, (error as Error)?.message ?? error);
}

/**
 * A store that fails or is slow must never break a request: a read becomes a miss, and the check for invalidated tags
 * says yes. Only invalidateTags() still fails: the caller must notice that.
 */
export function failSafeStore(store: TaggedStore, timeoutMilliseconds: number) {
  const tryOrFallback = async <Result>(operationName: string, operation: () => Promise<Result>, fallback: Result): Promise<Result> => {
    try {
      return await withTimeout(operation(), timeoutMilliseconds, operationName);
    } catch (error) {
      warnAtMostEveryTenSeconds(operationName, error);
      return fallback;
    }
  };
  return {
    invalidateTags: (tags: string[]) => store.invalidateTags(tags),
    get: (key: string) =>
      tryOrFallback<{ hit?: CacheHit; storeTimeMilliseconds?: number }>("get", () => store.get(key), {}),
    set: (key: string, item: CacheItem, maxAgeSeconds: number, createdAtMilliseconds: number) =>
      tryOrFallback<void>("set", () => store.set(key, item, maxAgeSeconds, createdAtMilliseconds), undefined),
    currentTimeMilliseconds: () =>
      tryOrFallback<number | undefined>("currentTimeMilliseconds", () => store.currentTimeMilliseconds(), undefined),
    wasAnyTagInvalidatedSince: (tags: string[], sinceMilliseconds: number) =>
      tryOrFallback("wasAnyTagInvalidatedSince", () => store.wasAnyTagInvalidatedSince(tags, sinceMilliseconds), true),
  };
}

export type FailSafeStore = ReturnType<typeof failSafeStore>;

/** Weak: in dev, every edit of the module with createCache() makes a new cache, and nobody uses the old one anymore. */
const referencesToStores = new Set<WeakRef<FailSafeStore>>();

export function registerStoreOfCache(store: FailSafeStore): void {
  referencesToStores.add(new WeakRef(store));
}

/** Trita.js does not know in which cache a tag from addCacheTags() is invalidated, so it asks them all. */
export function getStoresOfAllCaches(): FailSafeStore[] {
  return [...referencesToStores].flatMap((reference) => {
    const store = reference.deref();
    if (!store) referencesToStores.delete(reference);
    return store ?? [];
  });
}
