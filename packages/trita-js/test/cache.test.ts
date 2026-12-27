import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { Hono, type Context } from "hono";
import { describe, expect, test, vi } from "vitest";
import { createCache } from "../src/cache/result-cache.ts";
import { createMemoryStore } from "../src/cache/memory-store.ts";
import type { CacheStore } from "../src/cache/store.ts";
import { createTaggedStore } from "../src/cache/tagged-store.ts";
import { memoizePerRequest } from "../src/memoize-per-request.ts";
import { addCacheTags, limitCacheLifetime, reportCacheNoStore, reportCachePrivate, runInRequestScope } from "../src/request-scope.ts";
import { getRequestUrl } from "../src/url.server.ts";
import { addVaryHeaders, getRequestHeader } from "../src/request-headers.ts";
import { httpCacheHeaders } from "../src/adapters/hono/http-cache-headers.ts";
import { requestScope } from "../src/adapters/hono/request-scope.ts";
import { formatCacheControl, mayAnySharedCacheStore, parseCacheControl } from "../src/cache/cache-control.ts";
import { setDefaultCacheHeaders, type SetCacheHeaders } from "../src/cache/cache-headers.ts";

/** The standard cache headers, and the tags in a header of our own (xkey) for a cacheable response. */
const setCacheHeaders: SetCacheHeaders = (report, response) => {
  setDefaultCacheHeaders(report, response);
  if (report.isCacheable && report.tags.length) response.headers.set("xkey", [...report.tags].sort().join(" "));
};

/**
 * The cache of Trita.js, without React: a Hono app with requestScope() and httpCacheHeaders(), and data through cacheResult().
 * What httpCacheHeaders() makes of a request, you read from Cache-Control and the tag header (here xkey).
 */
function setup(store: CacheStore = createMemoryStore()) {
  const cache = createCache({ store, version: "t" });
  const app = new Hono();
  app.use(requestScope());
  app.use(httpCacheHeaders({ setCacheHeaders }));
  return { ...cache, app };
}

const get = async (app: Hono, path: string, headers?: Record<string, string>) => {
  const res = await app.request(path, { headers });
  return { res, body: await res.text(), cc: res.headers.get("cache-control") };
};

describe("cacheResult(): data between requests", () => {
  test("stores with limitCacheLifetime, and a hit does not call fn again", async () => {
    const { app, cacheResult } = setup();
    const fn = vi.fn(async (id: string) => {
      addCacheTags([`post:${id}`]);
      limitCacheLifetime({ maxAgeSeconds: 60 });
      return `post ${id}`;
    });
    const getPost = cacheResult(fn, { keyPrefix: "post" });
    app.get("/:id", async (c) => c.text(await getPost(c.req.param("id"))));

    const first = await get(app, "/1");
    const second = await get(app, "/1");
    expect(first.body).toBe("post 1");
    expect(second.body).toBe("post 1");
    expect(fn).toHaveBeenCalledTimes(1);
    // On a hit too, cacheResult() reports its tags and remaining time to the page.
    expect(second.res.headers.get("xkey")).toBe("post:1");
    expect(second.cc).toMatch(/^public, max-age=0, s-maxage=(59|60)$/);
  });

  test("different arguments are a different key", async () => {
    const { app, cacheResult } = setup();
    const fn = vi.fn(async (id: string) => (limitCacheLifetime({ maxAgeSeconds: 60 }), id));
    const getPost = cacheResult(fn, { keyPrefix: "post" });
    app.get("/:id", async (c) => c.text(await getPost(c.req.param("id"))));
    await get(app, "/1");
    await get(app, "/2");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  test("an argument that cannot be in the key: a clear error, and fn does not run", async () => {
    const { cacheResult } = setup();
    const fn = vi.fn(async (_filter: { query: URLSearchParams }) => "x");
    await expect(cacheResult(fn, { keyPrefix: "search" })({ query: new URLSearchParams("q=a") })).rejects.toThrow(/"search".*URLSearchParams/);
    expect(fn).not.toHaveBeenCalled();
  });

  test("two functions with the same keyPrefix share their data", async () => {
    const { cacheResult } = setup();
    const createReader = (load: () => string) =>
      cacheResult(async (_id: string) => (limitCacheLifetime({ maxAgeSeconds: 60 }), load()), { keyPrefix: "post" });
    expect(await createReader(() => "first")("1")).toBe("first");
    expect(await createReader(() => "second")("1")).toBe("first");
  });

  test("without limitCacheLifetime nothing is stored, and the page is not cached", async () => {
    const { app, cacheResult } = setup();
    const fn = vi.fn(async () => "x");
    const read = cacheResult(fn, { keyPrefix: "x" });
    app.get("/", async (c) => c.text(await read()));
    const first = await get(app, "/");
    await get(app, "/");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(first.cc).toBe("private, no-store");
  });

  test("reportCacheNoStore() in fn: not stored, and the page becomes no-store", async () => {
    const { app, cacheResult } = setup();
    const fn = vi.fn(async () => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      reportCacheNoStore();
      return "x";
    });
    const read = cacheResult(fn, { keyPrefix: "x" });
    app.get("/", async (c) => c.text(await read()));
    const first = await get(app, "/");
    await get(app, "/");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(first.cc).toBe("private, no-store");
  });

  test("reportCachePrivate() in fn: not stored (every visitor shares the store), and the page becomes private, no-cache", async () => {
    const { app, cacheResult } = setup();
    const fn = vi.fn(async () => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      reportCachePrivate();
      return "x";
    });
    const read = cacheResult(fn, { keyPrefix: "x" });
    app.get("/", async (c) => c.text(await read()));
    const first = await get(app, "/");
    await get(app, "/");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(first.cc).toBe("private, no-cache");
  });

  test("the shortest lifetime wins", async () => {
    const { app, cacheResult } = setup();
    const a = cacheResult(async () => (limitCacheLifetime({ maxAgeSeconds: 300 }), "a"), { keyPrefix: "a" });
    const b = cacheResult(async () => (limitCacheLifetime({ maxAgeSeconds: 30 }), "b"), { keyPrefix: "b" });
    app.get("/", async (c) => c.text((await a()) + (await b())));
    const { cc } = await get(app, "/");
    expect(cc).toBe("public, max-age=0, s-maxage=30");
  });

  test("tags up front (opts.tags) and tags from fn both go along", async () => {
    const { app, cacheResult } = setup();
    const read = cacheResult(
      async (id: string) => {
        addCacheTags(["from-fn"]);
        limitCacheLifetime({ maxAgeSeconds: 60 });
        return id;
      },
      { keyPrefix: "x", tags: (id) => [`up-front:${id}`] },
    );
    app.get("/", async (c) => c.text(await read("7")));
    expect((await get(app, "/")).res.headers.get("xkey")).toBe("from-fn up-front:7");
  });

  test("an error is not stored", async () => {
    const { app, cacheResult } = setup();
    let calls = 0;
    const read = cacheResult(
      async () => {
        limitCacheLifetime({ maxAgeSeconds: 60 });
        if (++calls === 1) throw new Error("not right now");
        return "good";
      },
      { keyPrefix: "x" },
    );
    app.get("/", async (c) => c.text(await read()));
    expect((await get(app, "/")).res.status).toBe(500);
    expect((await get(app, "/")).body).toBe("good");
    expect(calls).toBe(2);
  });

  test("simultaneous misses make one call together", async () => {
    const { cacheResult } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fn = vi.fn(async () => {
      await gate;
      limitCacheLifetime({ maxAgeSeconds: 60 });
      return "x";
    });
    const read = cacheResult(fn, { keyPrefix: "x" });
    const all = Promise.all([read(), read(), read()]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    expect(await all).toEqual(["x", "x", "x"]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("every request gets its own copy: changing it changes nothing for another request", async () => {
    const { cacheResult } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = cacheResult(
      async () => {
        await gate;
        limitCacheLifetime({ maxAgeSeconds: 60 });
        return { title: "original", tags: ["a"] };
      },
      { keyPrefix: "post" },
    );
    // Two requests at the same time, on one load: the second joins the first.
    const both = Promise.all([read(), read()]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    release();
    const [first, joined] = await both;
    first.title = "changed by the first request";
    first.tags.push("b");
    expect(joined).toEqual({ title: "original", tags: ["a"] });
    // And later, from the store.
    const fromStore = await read();
    expect(fromStore).toEqual({ title: "original", tags: ["a"] });
    fromStore.title = "changed by a later request";
    expect(await read()).toEqual({ title: "original", tags: ["a"] });
  });

  test("load gets nothing of the request that starts it: no URL, and an empty memoizePerRequest", async () => {
    const { cacheResult } = setup();
    const loadCurrentUser = vi.fn(async () => "a visitor");
    const currentUser = memoizePerRequest(loadCurrentUser);
    const read = cacheResult(
      async () => {
        limitCacheLifetime({ maxAgeSeconds: 60 });
        let url: string;
        try {
          url = getRequestUrl().href;
        } catch (error) {
          url = (error as Error).message;
        }
        return { url, user: await currentUser() };
      },
      { keyPrefix: "shared" },
    );
    const result = await runInRequestScope(new Request("https://example.com/private"), async () => {
      await currentUser(); // memoized in this request
      return read();
    });
    expect(result.url).toMatch(/getRequestUrl\(\) inside cacheResult\(\)/);
    // Not the memoized result of the request: inside load, currentUser() ran again, with an empty memory.
    expect(result.user).toBe("a visitor");
    expect(loadCurrentUser).toHaveBeenCalledTimes(2);
  });
});

describe("invalidateTags(): purging by tag", () => {
  test("after invalidateTags(), cacheResult() fetches again", async () => {
    const { app, cacheResult, invalidateTags } = setup();
    let version = 1;
    const read = cacheResult(
      async () => {
        addCacheTags(["post:1"]);
        limitCacheLifetime({ maxAgeSeconds: 60 });
        return `v${version}`;
      },
      { keyPrefix: "post" },
    );
    app.get("/", async (c) => c.text(await read()));
    expect((await get(app, "/")).body).toBe("v1");
    version = 2;
    expect((await get(app, "/")).body).toBe("v1"); // still from the cache
    await invalidateTags(["post:1"]);
    expect((await get(app, "/")).body).toBe("v2");
  });

  test("a different tag does not touch the item", async () => {
    const { app, cacheResult, invalidateTags } = setup();
    const fn = vi.fn(async () => (addCacheTags(["post:1"]), limitCacheLifetime({ maxAgeSeconds: 60 }), "x"));
    const read = cacheResult(fn, { keyPrefix: "post" });
    app.get("/", async (c) => c.text(await read()));
    await get(app, "/");
    await invalidateTags(["post:2"]);
    await get(app, "/");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("the store gets the tags once, without empty ones, and is not called without tags", async () => {
    const store = createMemoryStore();
    const invalidateInStore = vi.spyOn(store, "setTagInvalidationTime");
    const { invalidateTags } = createCache({ store });
    await invalidateTags([""]);
    expect(invalidateInStore).not.toHaveBeenCalled();
    await invalidateTags(["b", "a", "b", ""]);
    expect(invalidateInStore).toHaveBeenCalledExactlyOnceWith(["a", "b"], expect.any(Number), expect.any(Number));
  });

  test("a request that joins a load that started before an invalidate: it gets new data, and its page can be cached", async () => {
    const { app, cacheResult, invalidateTags } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let content = "old";
    const read = cacheResult(
      async () => {
        const loadedContent = content;
        await gate; // the CMS is slow: it answers with the content from before the change
        addCacheTags(["post:1"]);
        limitCacheLifetime({ maxAgeSeconds: 60 });
        return loadedContent;
      },
      { keyPrefix: "post" },
    );
    app.get("/", async (c) => c.text(await read()));
    const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

    const first = get(app, "/"); // starts the load
    await pause();
    content = "new";
    await invalidateTags(["post:1"]); // the webhook: post 1 changed
    await pause();
    const second = get(app, "/"); // starts after the invalidate, and joins the load of the first
    await pause();
    release();

    expect(await first).toMatchObject({ body: "old", cc: "private, no-store" });
    const { body, cc } = await second;
    expect(body).toBe("new");
    expect(cc).toBe("public, max-age=0, s-maxage=60");
  });

  test("data read before httpCacheHeaders() started (in earlier middleware), invalidated in between: not cached", async () => {
    const cache = createCache({ store: createMemoryStore(), version: "t" });
    const read = cache.cacheResult(async () => (addCacheTags(["post:1"]), limitCacheLifetime({ maxAgeSeconds: 60 }), "x"), { keyPrefix: "post" });
    const app = new Hono();
    app.use(requestScope());
    app.use(async (_c, next) => {
      await read(); // for example the menu, in middleware
      await new Promise((resolve) => setTimeout(resolve, 5));
      await cache.invalidateTags(["post:1"]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await next();
    });
    app.use(httpCacheHeaders({ setCacheHeaders }));
    app.get("/", (c) => c.text("page"));
    expect((await get(app, "/")).cc).toBe("private, no-store");
  });

  test("a tag that is purged during rendering: the page is not cached", async () => {
    const { app, cacheResult, invalidateTags } = setup();
    const read = cacheResult(async () => (addCacheTags(["post:1"]), limitCacheLifetime({ maxAgeSeconds: 60 }), "x"), { keyPrefix: "post" });
    app.get("/", async (c) => {
      const value = await read();
      await invalidateTags(["post:1"]); // for example a webhook that comes in at the same time
      return c.text(value);
    });
    const { cc } = await get(app, "/");
    expect(cc).toBe("private, no-store");
  });
});

describe("httpCacheHeaders(): the headers for a shared cache", () => {
  const cachedPage = (setupResult: ReturnType<typeof setup>, handler: (c: Context) => Response | Promise<Response>) => {
    const read = setupResult.cacheResult(async () => (addCacheTags(["t"]), limitCacheLifetime({ maxAgeSeconds: 60 }), "x"), { keyPrefix: "x" });
    setupResult.app.get("/", async (c) => {
      await read();
      return handler(c);
    });
  };

  test.each([
    ["a status that a shared cache may not store (500)", (c: Context) => c.text("broken", 500)],
    ["Set-Cookie", (c: Context) => (c.header("set-cookie", "a=1"), c.text("x"))],
  ])("%s → no-store", async (_, handler) => {
    const s = setup();
    cachedPage(s, handler);
    const res = await get(s.app, "/");
    expect(res.cc).toBe("private, no-store");
    expect(res.res.headers.get("xkey")).toBeNull();
  });

  test("Cache-Control private from the handler: stays as it is, streams, and gets nothing added", async () => {
    const s = setup();
    cachedPage(s, (c) => (c.header("cache-control", "private"), c.text("x")));
    const res = await get(s.app, "/");
    expect(res.cc).toBe("private");
    expect(res.res.headers.get("xkey")).toBeNull();
    expect(res.res.headers.get("vary")).toBeNull();
  });

  test("the Cache-Control of the handler stays, and dev says when it is too long; its Vary gets the reported names", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { app } = setup();
    app.get("/", (c) => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      getRequestHeader("accept-language");
      c.header("cache-control", "public, max-age=999");
      c.header("vary", "accept-encoding");
      return c.text("x");
    });
    const { res, cc } = await get(app, "/");
    expect(cc).toBe("public, max-age=999");
    expect(res.headers.get("vary")).toBe("accept-encoding, Accept-Language");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/longer than its data allows/));
    expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/Vary misses/));
  });

  test("limitCacheLifetime({ maxAgeSeconds: Infinity }) is capped at 365 days", async () => {
    const { app } = setup();
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: Infinity }), c.text("x")));
    expect((await get(app, "/")).cc).toBe(`public, max-age=0, s-maxage=${365 * 24 * 3600}`);
  });

  test("limitCacheLifetime({ maxAgeSeconds: 0 }) → no-store", async () => {
    const { app } = setup();
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 0 }), c.text("x")));
    expect((await get(app, "/")).cc).toBe("private, no-store");
  });

  test("POST passes through untouched", async () => {
    const { app } = setup();
    app.post("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), c.text("x")));
    const res = await app.request("/", { method: "POST" });
    expect(res.headers.get("cache-control")).toBeNull();
  });

  test("reportCacheNoStore() in middleware: private, no-store, unless the handler set a Cache-Control", async () => {
    const { app } = setup();
    app.use(async (c, next) => {
      if (c.req.header("x-admin")) reportCacheNoStore();
      await next();
    });
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), c.text("x")));
    app.get("/own", (c) => (c.header("cache-control", "private, max-age=60"), c.text("x")));
    expect((await get(app, "/", { "x-admin": "1" })).cc).toBe("private, no-store");
    expect((await get(app, "/own", { "x-admin": "1" })).cc).toBe("private, max-age=60");
    expect((await get(app, "/")).cc).toBe("public, max-age=0, s-maxage=60");
  });

  test("a response without a lifetime is not read first: one that never ends goes out at once", async () => {
    const { app } = setup();
    app.get("/", () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode("first")) })));
    const response = await app.request("/");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first");
    await reader.cancel();
  });

  test("without requestScope() earlier in the chain: a clear error", async () => {
    const app = new Hono();
    app.use(httpCacheHeaders({ setCacheHeaders }));
    app.get("/", (c) => c.text("x"));
    let error: unknown;
    app.onError((thrownError, c) => ((error = thrownError), c.text("error", 500)));
    await app.request("/");
    expect(String(error)).toContain("requestScope()");
  });
});

test("tags and header names as text instead of an array: a clear error, not a tag per character", async () => {
  const text = "news" as unknown as string[];
  await expect(createCache().invalidateTags(text)).rejects.toThrow('invalidateTags takes an array, such as invalidateTags(["news"])');
  expect(() => addCacheTags(text)).toThrow("addCacheTags takes an array");
  expect(() => addVaryHeaders(text)).toThrow("addVaryHeaders takes an array");
});

test("a cache that nobody uses anymore is no longer asked for its time", async () => {
  setFlagsFromString("--expose-gc");
  const collectGarbage = runInNewContext("gc") as () => void;
  const { app, cacheResult } = setup();
  app.get("/", async (c) => c.text(await cacheResult(async () => "x", { keyPrefix: "x" })()));
  let timesAsked = 0;
  // Not a vi.fn(): that keeps every promise it returned, and in Node 22 a promise keeps the request that made it.
  const getTime = async () => {
    timesAsked++;
    return Date.now();
  };
  const cachesInUse = new Set([createCache({ store: { ...createMemoryStore(), getTime } })]);
  await get(app, "/");
  expect(timesAsked).toBeGreaterThan(0);
  cachesInUse.clear();
  await vi.waitFor(async () => {
    collectGarbage();
    timesAsked = 0;
    await get(app, "/");
    expect(timesAsked).toBe(0);
  });
});

describe("a store that fails", () => {
  const broken = (): CacheStore => {
    const fail = () => Promise.reject(new Error("store gone"));
    return { get: fail, set: fail, getTime: fail, getTagInvalidationTimes: fail, setTagInvalidationTime: fail };
  };

  test("the request works, but nothing is stored and the page is not cached", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { app, cacheResult } = setup(broken());
    const fn = vi.fn(async () => (limitCacheLifetime({ maxAgeSeconds: 60 }), "x"));
    const read = cacheResult(fn, { keyPrefix: "x" });
    app.get("/", async (c) => c.text(await read()));
    const first = await get(app, "/");
    await get(app, "/");
    expect(first.body).toBe("x");
    expect(first.cc).toBe("private, no-store");
    expect(fn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test("a slow store: reading stops at readWriteTimeoutMilliseconds, and invalidateTags() at a limit of its own", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store: CacheStore = { ...createMemoryStore(), getTime: () => new Promise((resolve) => setTimeout(resolve, 60, Date.now())) };
    const load = vi.fn(async () => (limitCacheLifetime({ maxAgeSeconds: 60 }), "x"));

    const patient = createCache({ store, version: "t", readWriteTimeoutMilliseconds: 10 });
    const read = patient.cacheResult(load, { keyPrefix: "x" });
    expect([await read(), await read()]).toEqual(["x", "x"]);
    expect(load).toHaveBeenCalledTimes(2);
    await expect(patient.invalidateTags(["a"])).resolves.toBeUndefined();

    const impatient = createCache({ store, version: "t", invalidateTagsTimeoutMilliseconds: 10 });
    await expect(impatient.invalidateTags(["a"])).rejects.toThrow("invalidateTags took longer than 10 ms");
  });

  test("invalidateTags() does throw: a webhook must then give a 5xx", async () => {
    const { invalidateTags } = createCache({ store: broken() });
    await expect(invalidateTags(["a"])).rejects.toThrow("store gone");
  });
});

describe("parseCacheControl(): one reader for every Cache-Control field", () => {
  test("names in lowercase, values without quotes, a comma inside quotes stays, the first of two counts", () => {
    expect(parseCacheControl('Public, MAX-AGE=60, private="set-cookie, x", max-age=5, no-cache')).toEqual({
      public: true,
      "max-age": 60,
      private: "set-cookie, x",
      "no-cache": true,
    });
    expect(parseCacheControl(null)).toEqual({});
  });

  test("a lifetime: only a whole number of seconds, otherwise left out", () => {
    expect(parseCacheControl('max-age="60", s-maxage=abc, stale-if-error=-1, stale-while-revalidate')).toEqual({ "max-age": 60 });
    expect(parseCacheControl("s-maxage=abc, s-maxage=60")).toEqual({}); // the first counts
  });

  test("formatCacheControl(): the way back", () => {
    for (const value of ["public, max-age=0, s-maxage=60", "private, no-store", 'private="set-cookie, x", no-cache', 'x="a\\"b"']) {
      expect(formatCacheControl(parseCacheControl(value))).toBe(value);
    }
    expect(formatCacheControl({ public: undefined, "max-age": 1.9, "s-maxage": Infinity, "stale-if-error": -1, "stale-while-revalidate": NaN })).toBe(
      "max-age=1, s-maxage=2147483648, stale-if-error=0, stale-while-revalidate=0",
    );
  });

  test("mayAnySharedCacheStore(): each field on its own", () => {
    const allows = (headers: Record<string, string>) => mayAnySharedCacheStore(new Headers(headers));
    expect(allows({ "cache-control": "public" })).toBe(true);
    expect(allows({ "cache-control": "max-age=0" })).toBe(false);
    expect(allows({ "cache-control": "no-cache", "cdn-cache-control": "max-age=60" })).toBe(true);
    expect(allows({ "cache-control": "private", "cdn-cache-control": "max-age=60" })).toBe(true);
    expect(allows({ "cache-control": 'public, private="set-cookie"' })).toBe(false);
    expect(allows({})).toBe(false);
  });
});

describe("memoizePerRequest(): per request", () => {
  test("within a request one call, the next request starts empty", async () => {
    const fn = vi.fn(async (id: number) => ({ id }));
    const load = memoizePerRequest(fn);
    const app = new Hono();
    app.use(requestScope());
    app.get("/", async (c) => {
      const [a, b] = await Promise.all([load(1), load(1)]);
      await load(2);
      return c.json({ same: a === b });
    });
    expect(await (await app.request("/")).json()).toEqual({ same: true });
    await app.request("/");
    expect(fn).toHaveBeenCalledTimes(4); // per request: id 1 and id 2
  });

  test("plain objects are compared by content, any other object by identity", async () => {
    const fn = vi.fn(async (_value: unknown) => ({}));
    const load = memoizePerRequest(fn);
    await runInRequestScope(new Request("https://example.com/"), async () => {
      expect(load({ a: 1, b: 2 })).toBe(load({ b: 2, a: 1 }));
      const query = new URLSearchParams("q=a");
      expect(load(query)).toBe(load(query));
      expect(load(query)).not.toBe(load(new URLSearchParams("q=b")));
      expect(load({ query })).toBe(load({ query }));
    });
    expect(fn).toHaveBeenCalledTimes(4);
  });

  test("outside a request: a clear error, right away", () => {
    const load = memoizePerRequest(async () => 1);
    expect(() => load()).toThrow("requestScope()");
  });
});

describe("httpCacheHeaders(): checks against invalidations and every shared-cache field", () => {
  // Its own tag: the stores of every cache in this file are asked, and tests with a fake clock left marks
  // of other tags in the future.
  /** A page whose tags come from addCacheTags() around its own fetch, without cacheResult(). */
  function setupWithoutCacheResult(invalidatesWhileRendering: boolean) {
    const cache = createCache({ store: createMemoryStore(), version: "t" });
    const app = new Hono();
    app.use(requestScope());
    app.get("/", httpCacheHeaders({ setCacheHeaders }), async (c) => {
      addCacheTags(["weather"]);
      limitCacheLifetime({ maxAgeSeconds: 60 });
      if (invalidatesWhileRendering) await cache.invalidateTags(["weather"]);
      return c.text("news");
    });
    return app;
  }

  test("tags without cacheResult(): cacheable when nothing was invalidated", async () => {
    const { cc, res } = await get(setupWithoutCacheResult(false), "/");
    expect(cc).toBe("public, max-age=0, s-maxage=60");
    expect(res.headers.get("xkey")).toBe("weather");
  });

  test("tags without cacheResult(): a tag invalidated while the page renders makes it not cacheable", async () => {
    const { cc, res } = await get(setupWithoutCacheResult(true), "/");
    expect(cc).toBe("private, no-store");
    expect(res.headers.get("xkey")).toBeNull();
  });

  test.each(["the first request", "a later request"])("a slow store, %s: a tag that another server invalidates right after the page started", async (which) => {
    const memoryStore = createMemoryStore();
    const answerAfterAWhile = async <Result>(operation: () => Promise<Result>): Promise<Result> => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return operation();
    };
    createCache({
      store: {
        ...memoryStore,
        getTime: () => answerAfterAWhile(() => memoryStore.getTime()),
        getTagInvalidationTimes: (tags) => answerAfterAWhile(() => memoryStore.getTagInvalidationTimes(tags)),
      },
      version: "t",
    });
    // Another server, that is closer to the same store. Not createCache(): this server would then ask that one too.
    const taggedStore = createTaggedStore(memoryStore);
    const app = new Hono();
    app.use(requestScope());
    app.get("/:tag", httpCacheHeaders({ setCacheHeaders }), async (c) => {
      const tag = c.req.param("tag");
      addCacheTags([tag]);
      limitCacheLifetime({ maxAgeSeconds: 60 });
      if (tag === "stocks") {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await taggedStore.invalidateTags([tag]);
      }
      return c.text("news");
    });
    if (which === "a later request") expect((await get(app, "/bonds")).cc).toBe("public, max-age=0, s-maxage=60");
    expect((await get(app, "/stocks")).cc).toBe("private, no-store");
  });

  test("Cache-Control no-store with a CDN-Cache-Control that lets a CDN store it: the rest is filled in", async () => {
    createCache({ store: createMemoryStore(), version: "t" });
    const app = new Hono();
    app.use(requestScope());
    // Not "weather": the test before invalidated it, and within the same millisecond that still counts.
    app.get("/", httpCacheHeaders({ setCacheHeaders }), async (c) => {
      addCacheTags(["forecast"]);
      limitCacheLifetime({ maxAgeSeconds: 60 });
      return c.text("news", 200, { "Cache-Control": "no-store", "CDN-Cache-Control": "max-age=60" });
    });
    const { cc, res } = await get(app, "/");
    expect(cc).toBe("no-store");
    expect(res.headers.get("cdn-cache-control")).toBe("max-age=60");
    expect(res.headers.get("xkey")).toBe("forecast");
  });

  test("cacheResult() inside another cacheResult(): an error, also for the same cache", async () => {
    const { cacheResult } = createCache({ store: createMemoryStore(), version: "t" });
    const cms = cacheResult(async () => "content", { keyPrefix: "cms-inside-page" });
    const page = cacheResult(async () => `page with ${await cms()}`, { keyPrefix: "page-around-cms" });
    await expect(runInRequestScope(new Request("http://localhost/"), () => page())).rejects.toThrow(
      /cacheResult\(\) with keyPrefix "cms-inside-page" inside another cacheResult\(\)/,
    );
  });
});
