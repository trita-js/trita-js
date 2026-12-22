import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, test, vi } from "vitest";
import { createCache } from "../src/cache/result-cache.ts";
import { createMemoryStore } from "../src/cache/memory-store.ts";
import { createTaggedStore, LONGEST_LIFETIME_SECONDS } from "../src/cache/tagged-store.ts";
import { addCacheTags, limitCacheLifetime } from "../src/request-scope.ts";
import { createSharedStore } from "./shared-store.ts";
import { countOutdatedReads, findBrokenPromises } from "./store-check.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe.each([
  ["createMemoryStore()", () => createMemoryStore()],
  ["a store that servers share", () => createSharedStore().connect()],
])("%s", (_name, createStore) => {
  test("keeps what CacheStore promises", async () => {
    expect(await findBrokenPromises(createStore())).toEqual([]);
  });

  test("servers that read and invalidate at once: never outdated data", async () => {
    const store = createStore();
    const counts = await countOutdatedReads(() => store, { durationMilliseconds: 800 });
    expect(counts.outdated).toBe(0);
    expect(counts.loads).toBeLessThan(counts.reads);
    expect(counts.invalidations).toBeGreaterThan(10);
  });
});

describe("a store that servers share", () => {
  test("the invalidation times get lost, as when the memory is full: data is loaded again, never outdated", async () => {
    const { connect, loseInvalidationTimes } = createSharedStore();
    const counts = await countOutdatedReads(connect, { durationMilliseconds: 1500, loseInvalidationTimes });
    expect(counts.losses).toBeGreaterThan(5);
    expect(counts.outdated).toBe(0);
  });

  test("the check itself finds outdated data: a store per server", async () => {
    const counts = await countOutdatedReads(() => createMemoryStore(), { durationMilliseconds: 500 });
    expect(counts.outdated).toBeGreaterThan(0);
  });

  test("the check of the promises finds a store that overwrites a later time", async () => {
    expect(await findBrokenPromises(createSharedStore({ keepsLatestTime: false }).connect())).toEqual(["setTagInvalidationTime() keeps a later time"]);
  });
});

describe("createMemoryStore()", () => {
  test("maxItems: drops the item unused the longest", async () => {
    const store = createMemoryStore({ maxItems: 2 });
    await store.set("a", bytes("a"), 60);
    await store.set("b", bytes("b"), 60);
    await store.get("a"); // b is now the one unused the longest
    await store.set("c", bytes("c"), 60);
    expect(await Promise.all(["a", "b", "c"].map(async (key) => (await store.get(key)) !== undefined))).toEqual([true, false, true]);
  });

  test("drops items and invalidation times that are too old", async () => {
    vi.useFakeTimers();
    const store = createMemoryStore();
    await store.set("a", bytes("a"), 60);
    await store.setTagInvalidationTime(["old"], Date.now(), 60);
    vi.advanceTimersByTime(61_000);
    await store.setTagInvalidationTime(["new"], Date.now(), 60);
    expect(await store.get("a")).toBeUndefined();
    expect(await store.getTagInvalidationTimes(["old", "new"])).toEqual([undefined, Date.now()]);
    vi.useRealTimers();
  });
});

test("a read after invalidateTags() does not get the result of a load that started before it", async () => {
  let version = 1;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const load = vi.fn(async () => {
    const loadedVersion = version;
    await gate;
    addCacheTags(["post"]);
    limitCacheLifetime({ maxAgeSeconds: 60 });
    return loadedVersion;
  });
  const { cacheResult, invalidateTags } = createCache({ version: "t" });
  const read = cacheResult(load, { keyPrefix: "x" });

  const before = read();
  await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
  version = 2;
  await invalidateTags(["post"]);
  const after = [read(), read()];
  await sleep(10);
  expect(load).toHaveBeenCalledOnce(); // they wait for the running load: whether it is outdated is known after it
  release();

  expect(await before).toBe(1);
  expect(await Promise.all(after)).toEqual([2, 2]);
  expect(load).toHaveBeenCalledTimes(2);
});

describe("the data in a store", () => {
  const cacheOf = (value: unknown) => {
    const load = vi.fn(async () => (limitCacheLifetime({ maxAgeSeconds: 60 }), value));
    return { load, read: createCache({ version: "t" }).cacheResult(load, { keyPrefix: "x" }) };
  };

  test("a Date, Map, BigInt and undefined stay what they are, the first time and from the store", async () => {
    const value = { date: new Date(0), map: new Map([["a", 1]]), big: 1n, missing: undefined };
    const { read, load } = cacheOf(value);
    expect(await read()).toStrictEqual(value);
    expect(await read()).toStrictEqual(value);
    expect(load).toHaveBeenCalledOnce();
  });

  test("the instance of a class is a plain object from the first time on", async () => {
    class Post {
      title = "a";
    }
    const { read } = cacheOf(new Post());
    expect(await read()).toStrictEqual({ title: "a" });
    expect(await read()).toStrictEqual({ title: "a" });
  });

  test("a function in it: a clear error", async () => {
    await expect(cacheOf({ format: () => "a" }).read()).rejects.toThrow(/keyPrefix "x": the result cannot be stored/);
  });

  test("bytes that cannot be read, such as of a newer Node: loaded again", async () => {
    const store = createMemoryStore();
    const load = vi.fn(async () => (limitCacheLifetime({ maxAgeSeconds: 60 }), "x"));
    const read = createCache({ store, version: "t" }).cacheResult(load, { keyPrefix: "x" });
    vi.spyOn(store, "get").mockResolvedValue(bytes("not an item"));
    expect(await read()).toBe("x");
    expect(load).toHaveBeenCalledOnce();
  });

  test("until you call invalidateTags() is 365 days for the store, and the invalidation times stay that long", async () => {
    const store = createMemoryStore();
    const set = vi.spyOn(store, "set");
    const setTagInvalidationTime = vi.spyOn(store, "setTagInvalidationTime");
    const { cacheResult, invalidateTags } = createCache({ store, version: "t" });
    await cacheResult(async () => (addCacheTags(["a"]), limitCacheLifetime({ maxAgeSeconds: Infinity }), "x"), { keyPrefix: "x" })();
    await invalidateTags(["a"]);
    expect(set.mock.calls[0]![2]).toBe(LONGEST_LIFETIME_SECONDS);
    expect(setTagInvalidationTime).toHaveBeenLastCalledWith(["a"], expect.any(Number), LONGEST_LIFETIME_SECONDS);
  });

  test("an item from before the invalidation times got lost is not valid any more", async () => {
    const { connect, loseInvalidationTimes } = createSharedStore();
    const store = createTaggedStore(connect());
    const { storeTimeMilliseconds } = await store.get("x");
    await store.set("x", { value: bytes("old"), tags: ["a"] }, 60, storeTimeMilliseconds);
    expect((await store.get("x")).hit).toBeDefined();
    await store.invalidateTags(["a"]);
    loseInvalidationTimes();
    expect((await store.get("x")).hit).toBeUndefined();
    expect((await store.get("x")).hit).toBeUndefined();
  });
});
