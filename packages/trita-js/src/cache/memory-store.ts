import type { CacheStore } from "./store.ts";

/**
 * A store in the memory of this process, for one server. Above maxItems it drops the item that has gone unused the
 * longest.
 */
export function createMemoryStore({ maxItems = 1000 }: { maxItems?: number } = {}): CacheStore {
  const itemsByKey = new Map<string, { item: Uint8Array; expiresAt: number }>();
  const invalidationTimesByTag = new Map<string, number>();

  return {
    async get(key) {
      const stored = itemsByKey.get(key);
      if (!stored) return undefined;
      // A Map keeps the order of insertion: moved to the end, the first one is unused the longest.
      itemsByKey.delete(key);
      if (stored.expiresAt <= Date.now()) return undefined;
      itemsByKey.set(key, stored);
      return stored.item;
    },
    async set(key, item, maxAgeSeconds) {
      itemsByKey.delete(key);
      itemsByKey.set(key, { item, expiresAt: Date.now() + maxAgeSeconds * 1000 });
      if (itemsByKey.size > maxItems) itemsByKey.delete(itemsByKey.keys().next().value!);
    },
    async getTime() {
      return Date.now();
    },
    async getTagInvalidationTimes(tags) {
      return tags.map((tag) => invalidationTimesByTag.get(tag));
    },
    async setTagInvalidationTime(tags, time, maxAgeSeconds) {
      for (const tag of tags) invalidationTimesByTag.set(tag, Math.max(time, invalidationTimesByTag.get(tag) ?? 0));
      const oldestTime = Date.now() - maxAgeSeconds * 1000;
      for (const [tag, invalidationTime] of invalidationTimesByTag) {
        if (invalidationTime < oldestTime) invalidationTimesByTag.delete(tag);
      }
    },
  };
}
