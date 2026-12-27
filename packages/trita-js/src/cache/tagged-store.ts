import { deserialize, serialize } from "node:v8";
import type { CacheStore } from "./store.ts";

/** Data, with the tags that invalidate it. */
export interface CacheItem {
  /** Serialized: whoever reads it makes a copy of its own. */
  value: Uint8Array;
  tags: string[];
}

export interface CacheHit extends CacheItem {
  remainingSeconds: number;
}

export interface CacheRead {
  hit?: CacheHit;
  /** On the clock of the store: after a miss, the start time of the work that follows. */
  storeTimeMilliseconds: number;
}

interface StoredItem extends CacheItem {
  createdAtMilliseconds: number;
  expiresAtMilliseconds: number;
}

/** No item is older than this, so that a store can drop old invalidation times. */
export const LONGEST_LIFETIME_SECONDS = 365 * 24 * 3600;

/**
 * Among the tags: since when the invalidation times are complete. When it is gone, all of them are, and what was made
 * before the new one may have been invalidated. Tags of an app are never empty.
 */
const COMPLETE_SINCE_TAG = "";
/** Puts that time far in the future, so that a store never drops it for its age. */
const COMPLETE_SINCE_OFFSET = 4_000_000_000_000_000;

/** Undefined for what this version of Node cannot read: another server may run a newer one. */
function readStoredItem(bytes: Uint8Array): StoredItem | undefined {
  try {
    return deserialize(bytes) as StoredItem;
  } catch {
    return undefined;
  }
}

/**
 * The rules for tags and time, on top of a store. An item is valid when none of its tags was invalidated since the work
 * for it started. That is checked on every read, so writing needs no check: an outdated item is a miss.
 */
export function createTaggedStore(store: CacheStore) {
  let isPrepared = false;
  /** Only while it runs: in Node 22 a promise keeps the request that made it, with everything in it. */
  let pendingPreparation: Promise<void> | undefined;

  const noteCompleteSinceNow = async () =>
    store.setTagInvalidationTime([COMPLETE_SINCE_TAG], COMPLETE_SINCE_OFFSET + (await store.getTime()), LONGEST_LIFETIME_SECONDS);

  /** Before the first time is read: otherwise the first data in a new store would be older than its invalidation times. */
  const prepare = async () => {
    const [completeSince] = await store.getTagInvalidationTimes([COMPLETE_SINCE_TAG]);
    if (completeSince === undefined) await noteCompleteSinceNow();
    isPrepared = true;
  };

  const currentTimeMilliseconds = async (): Promise<number> => {
    if (!isPrepared) {
      await (pendingPreparation ??= prepare().finally(() => {
        pendingPreparation = undefined;
      }));
    }
    return store.getTime();
  };

  /** At or after sinceMilliseconds. Also true when it can no longer be known. */
  const wasAnyTagInvalidatedSince = async (tags: string[], sinceMilliseconds: number): Promise<boolean> => {
    if (!tags.length) return false;
    const [completeSince, ...times] = await store.getTagInvalidationTimes([COMPLETE_SINCE_TAG, ...tags]);
    if (completeSince === undefined) {
      await noteCompleteSinceNow();
      return true;
    }
    return completeSince - COMPLETE_SINCE_OFFSET > sinceMilliseconds || times.some((time) => time !== undefined && time >= sinceMilliseconds);
  };

  return {
    currentTimeMilliseconds,
    wasAnyTagInvalidatedSince,
    async get(key: string): Promise<CacheRead> {
      const [bytes, storeTimeMilliseconds] = await Promise.all([store.get(key), currentTimeMilliseconds()]);
      const stored = bytes && readStoredItem(bytes);
      if (!stored || stored.expiresAtMilliseconds <= storeTimeMilliseconds) return { storeTimeMilliseconds };
      if (await wasAnyTagInvalidatedSince(stored.tags, stored.createdAtMilliseconds)) return { storeTimeMilliseconds };
      const remainingSeconds = (stored.expiresAtMilliseconds - storeTimeMilliseconds) / 1000;
      return { storeTimeMilliseconds, hit: { value: stored.value, tags: stored.tags, remainingSeconds } };
    },
    /** createdAtMilliseconds is the storeTimeMilliseconds of the get() before the work. */
    async set(key: string, { value, tags }: CacheItem, maxAgeSeconds: number, createdAtMilliseconds: number): Promise<void> {
      const lifetimeSeconds = Math.min(maxAgeSeconds, LONGEST_LIFETIME_SECONDS);
      const stored: StoredItem = {
        value,
        tags,
        createdAtMilliseconds,
        expiresAtMilliseconds: createdAtMilliseconds + lifetimeSeconds * 1000,
      };
      await store.set(key, serialize(stored), lifetimeSeconds);
    },
    /** Marks the tags as invalidated now. */
    async invalidateTags(tags: string[]): Promise<void> {
      await store.setTagInvalidationTime(tags, await store.getTime(), LONGEST_LIFETIME_SECONDS);
    },
  };
}

export type TaggedStore = ReturnType<typeof createTaggedStore>;
