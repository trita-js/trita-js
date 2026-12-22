import { setTimeout as sleep } from "node:timers/promises";
import { createCache } from "../src/cache/result-cache.ts";
import type { CacheStore } from "../src/cache/store.ts";
import { createTaggedStore } from "../src/cache/tagged-store.ts";
import { addCacheTags, limitCacheLifetime } from "../src/request-scope.ts";

/**
 * Several servers read and invalidate at once, and some calls lose the invalidation times. Counts the reads that gave
 * data from before an invalidation that had finished: that must be none.
 */
export async function countOutdatedReads(
  connect: () => CacheStore,
  { durationMilliseconds, loseInvalidationTimes }: { durationMilliseconds: number; loseInvalidationTimes?: () => unknown },
) {
  const NUMBER_OF_POSTS = 100;
  const versions = new Map<string, number>();
  const invalidatedVersions = new Map<string, number>();
  const counts = { reads: 0, loads: 0, invalidations: 0, losses: 0, outdated: 0 };
  const servers = Array.from({ length: 4 }, () => {
    const cache = createCache({ store: connect(), version: "check" });
    const readVersion = cache.cacheResult(
      async (id: string) => {
        counts.loads++;
        const version = versions.get(id) ?? 0;
        await sleep(Math.random() * 5);
        addCacheTags([id]);
        limitCacheLifetime({ maxAgeSeconds: 60 });
        return version;
      },
      { keyPrefix: "post" },
    );
    return { readVersion, invalidateTags: cache.invalidateTags };
  });
  const anyOf = <Item>(items: Item[]): Item => items[Math.floor(Math.random() * items.length)]!;
  const anyPost = () => `post:${Math.floor(Math.random() * NUMBER_OF_POSTS)}`;
  const endTime = Date.now() + durationMilliseconds;
  const repeat = async (work: () => Promise<void>) => {
    while (Date.now() < endTime) await work();
  };

  await Promise.all([
    ...Array.from({ length: 30 }, () =>
      repeat(async () => {
        const id = anyPost();
        const expectedVersion = invalidatedVersions.get(id) ?? 0;
        if ((await anyOf(servers).readVersion(id)) < expectedVersion) counts.outdated++;
        counts.reads++;
        await sleep(0); // a store in memory never waits: let the others go on
      }),
    ),
    ...Array.from({ length: 2 }, () =>
      repeat(async () => {
        const id = anyPost();
        const version = (versions.get(id) ?? 0) + 1;
        versions.set(id, version);
        await anyOf(servers).invalidateTags([id]);
        invalidatedVersions.set(id, Math.max(version, invalidatedVersions.get(id) ?? 0));
        counts.invalidations++;
        await sleep(10);
      }),
    ),
    repeat(async () => {
      await sleep(100);
      if (!loseInvalidationTimes) return;
      await loseInvalidationTimes();
      counts.losses++;
    }),
  ]);
  return counts;
}

/** What each function of a store promises. Gives the names of the promises it breaks. */
export async function findBrokenPromises(store: CacheStore): Promise<string[]> {
  const broken: string[] = [];
  const check = (name: string, isKept: boolean) => {
    if (!isKept) broken.push(name);
  };
  const item = Uint8Array.from({ length: 256 }, (_, byte) => byte);

  check("get() of an unknown key gives undefined", (await store.get("unknown")) === undefined);
  await store.set("key:[\"é\"]", item, 60);
  check("get() gives the bytes of set()", Buffer.from((await store.get("key:[\"é\"]")) ?? []).equals(item));

  const time = await store.getTime();
  check("getTime() is in milliseconds", Number.isInteger(time) && Math.abs(time - Date.now()) < 60_000);

  await store.setTagInvalidationTime(["a", "é 1"], time, 60);
  await store.setTagInvalidationTime(["a"], time - 10, 60);
  const times = await store.getTagInvalidationTimes(["é 1", "unknown", "a"]);
  check("getTagInvalidationTimes() keeps the order, and gives undefined for an unknown tag", times.length === 3 && times[0] === time && times[1] === undefined);
  check("setTagInvalidationTime() keeps a later time", times[2] === time);

  await store.setTagInvalidationTime(["old"], time - 120_000, 3600);
  // Trita.js keeps a time far in the future among them, which must survive the cleaning.
  const taggedStore = createTaggedStore(store);
  const startTime = await taggedStore.currentTimeMilliseconds();
  await store.setTagInvalidationTime(["new"], time, 60);
  check("setTagInvalidationTime() drops only old times", !(await taggedStore.wasAnyTagInvalidatedSince(["unknown"], startTime)));
  return broken;
}
