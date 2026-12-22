import { setTimeout as sleep } from "node:timers/promises";
import type { CacheStore } from "../src/cache/store.ts";

/**
 * A store that several servers share, as over a network: only a single call is atomic, and each takes a while. connect()
 * gives a server its own CacheStore.
 */
export function createSharedStore({ keepsLatestTime = true } = {}) {
  const items = new Map<string, Uint8Array>();
  const times = new Map<string, number>();
  const overNetwork = async <Result>(work: () => Result): Promise<Result> => {
    await sleep(Math.random() * 3);
    const result = work();
    await sleep(Math.random() * 3);
    return result;
  };
  const connect = (): CacheStore => ({
    get: (key) => overNetwork(() => items.get(key)),
    set: (key, item) => overNetwork(() => void items.set(key, item)),
    getTime: () => overNetwork(() => Date.now()),
    getTagInvalidationTimes: (tags) => overNetwork(() => tags.map((tag) => times.get(tag))),
    setTagInvalidationTime: (tags, time) =>
      overNetwork(() => {
        for (const tag of tags) times.set(tag, keepsLatestTime ? Math.max(time, times.get(tag) ?? 0) : time);
      }),
  });
  return { connect, loseInvalidationTimes: () => times.clear() };
}
