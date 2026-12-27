import { Hono } from "hono";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createCache } from "../src/cache/result-cache.ts";
import { createMemoryStore } from "../src/cache/memory-store.ts";
import { getCacheReport, varyFromReport, cacheControlFromReport, setDefaultCacheHeaders, type CacheReportSnapshot, type SetCacheHeaders } from "../src/cache/cache-headers.ts";
import { formatCacheControl, parseCacheControl } from "../src/cache/cache-control.ts";
import { warnAboutCacheReportWithoutHeader } from "../src/cache/cache-header-contradictions.ts";
import { startHttpCacheHeaders } from "../src/cache/http-cache-headers.ts";
import { httpCacheHeaders } from "../src/adapters/hono/http-cache-headers.ts";
import { requestScope } from "../src/adapters/hono/request-scope.ts";
import { addVaryHeaders, getRequestHeader } from "../src/request-headers.ts";
import { addCacheTags, getCurrentRequestScope, limitCacheLifetime, reportCacheNoStore, reportCachePrivate, runInRequestScope } from "../src/request-scope.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const reportOf = (overrides: Partial<CacheReportSnapshot>): CacheReportSnapshot => ({
  isCacheable: true,
  isPrivate: false,
  isNoStore: false,
  maxAgeSeconds: 60,
  staleWhileRevalidateSeconds: 0,
  tags: [],
  vary: [],
  isComplete: true,
  ...overrides,
});

const cacheControlOf = (report: CacheReportSnapshot) => formatCacheControl(cacheControlFromReport(report));

describe("cacheControlFromReport()", () => {
  test("public, max-age=0 for the browser, s-maxage from the report", () => {
    expect(cacheControlOf(reportOf({}))).toBe("public, max-age=0, s-maxage=60");
  });

  test("an object with the names of the standard; stale-while-revalidate when the data allowed it", () => {
    expect(cacheControlFromReport(reportOf({ staleWhileRevalidateSeconds: 30 }))).toEqual({
      public: true,
      "max-age": 0,
      "s-maxage": 60,
      "stale-while-revalidate": 30,
    });
  });

  test("until you call invalidateTags() (Infinity), or longer than 365 days: 365 days", () => {
    expect(cacheControlOf(reportOf({ maxAgeSeconds: Infinity, staleWhileRevalidateSeconds: Infinity }))).toBe(
      `public, max-age=0, s-maxage=${365 * 24 * 3600}, stale-while-revalidate=${365 * 24 * 3600}`,
    );
  });

  test("not cacheable, nothing reported, or less than a second: private, no-store", () => {
    expect(cacheControlOf(reportOf({ isCacheable: false }))).toBe("private, no-store");
    expect(cacheControlOf(reportOf({ maxAgeSeconds: undefined }))).toBe("private, no-store");
    // Not complete: a personal page that streams, whose parts may still report.
    expect(cacheControlOf(reportOf({ isComplete: false }))).toBe("private, no-store");
    expect(cacheControlOf(reportOf({ maxAgeSeconds: 0.5 }))).toBe("private, no-store");
  });

  test("reportCachePrivate(): private, no-cache, also while it streams; with no-store too: private, no-store", () => {
    expect(cacheControlOf(reportOf({ isCacheable: false, isPrivate: true }))).toBe("private, no-cache");
    expect(cacheControlOf(reportOf({ isCacheable: false, isPrivate: true, maxAgeSeconds: undefined }))).toBe("private, no-cache");
    expect(cacheControlOf(reportOf({ isCacheable: false, isPrivate: true, isComplete: false }))).toBe("private, no-cache");
    expect(cacheControlOf(reportOf({ isCacheable: false, isPrivate: true, isNoStore: true }))).toBe("private, no-store");
  });
});

describe("varyFromReport()", () => {
  test("the reported names as Vary, written as usual; undefined without any", () => {
    expect(varyFromReport(reportOf({ vary: ["accept-language", "cookie"] }), null)).toBe("Accept-Language, Cookie");
    expect(varyFromReport(reportOf({}), null)).toBeUndefined();
  });

  test("after the names of an existing Vary, each once; * is everything already", () => {
    const report = reportOf({ vary: ["accept-language", "cookie"] });
    expect(varyFromReport(report, "Origin, COOKIE")).toBe("Origin, COOKIE, Accept-Language");
    expect(varyFromReport(report, "*")).toBe("*");
    expect(varyFromReport(reportOf({}), "Origin")).toBe("Origin");
  });
});

describe("getCacheReport()", () => {
  test("a copy of what was reported so far, not complete; undefined outside the request scope", () => {
    expect(getCacheReport()).toBeUndefined();
    runInRequestScope(new Request("http://localhost/", { headers: { "accept-language": "nl" } }), () => {
      addCacheTags(["article:1"]);
      limitCacheLifetime({ maxAgeSeconds: 60, staleWhileRevalidateSeconds: 10 });
      getRequestHeader("accept-language");
      const report = getCacheReport()!;
      expect(report).toEqual({
        isCacheable: true,
        isPrivate: false,
        isNoStore: false,
        maxAgeSeconds: 60,
        staleWhileRevalidateSeconds: 10,
        tags: ["article:1"],
        vary: ["accept-language"],
        isComplete: false,
      });
      expect(Object.isFrozen(report)).toBe(true);
      addCacheTags(["article:2"]);
      expect(report.tags).toEqual(["article:1"]);
      reportCacheNoStore();
      expect(getCacheReport()!.isCacheable).toBe(false);
    });
  });

  test("reportCacheNoStore() after the headers of a private page went out: a warning in dev", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    runInRequestScope(new Request("https://example.com/"), () => {
      const scope = getCurrentRequestScope()!;
      scope.isUnderHttpCacheHeaders = true;
      reportCachePrivate();
      scope.areStreamedPageHeadersSent = true;
      reportCacheNoStore();
      reportCacheNoStore();
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("reportCacheNoStore() inside <Suspense>"));
    warn.mockRestore();
  });

  test("reportCachePrivate() and reportCacheNoStore(): each its own field, neither cacheable", () => {
    runInRequestScope(new Request("http://localhost/"), () => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      reportCachePrivate();
      expect(getCacheReport()).toMatchObject({ isCacheable: false, isPrivate: true, isNoStore: false });
      reportCacheNoStore();
      expect(getCacheReport()).toMatchObject({ isCacheable: false, isPrivate: true, isNoStore: true });
    });
  });

  test("nothing reported: not cacheable", () => {
    runInRequestScope(new Request("http://localhost/"), () => {
      expect(getCacheReport()!.isCacheable).toBe(false);
      expect(getCacheReport()!.maxAgeSeconds).toBeUndefined();
    });
  });
});

describe("addVaryHeaders()", () => {
  test("reports the names, without reading them; Host is part of the URL", () => {
    runInRequestScope(new Request("http://localhost/"), () => {
      addVaryHeaders(["Authorization", "accept-language", "host"]);
      expect(getCacheReport()!.vary).toEqual(["authorization", "accept-language"]);
    });
  });

  test("inside cacheResult(): an error, the header is then not in the key of the data", async () => {
    const cache = createCache({ store: createMemoryStore(), version: "t" });
    const read = cache.cacheResult(async () => (addVaryHeaders(["authorization"]), "x"), { keyPrefix: "x" });
    await runInRequestScope(new Request("http://localhost/"), async () => {
      await expect(read()).rejects.toThrow(/addVaryHeaders\(\["authorization"\]\) inside cacheResult\(\)/);
    });
  });

  test("outside the request scope: nothing", () => {
    expect(() => addVaryHeaders(["authorization"])).not.toThrow();
  });

  test("under httpCacheHeaders(): in the Vary of the standard headers", async () => {
    const app = new Hono();
    app.use(requestScope());
    app.use(httpCacheHeaders());
    app.get("/", (c) => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      addVaryHeaders(["authorization"]);
      return c.text("x");
    });
    const response = await app.request("/");
    expect(response.headers.get("vary")).toBe("Authorization");
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
  });
});

describe("setDefaultCacheHeaders()", () => {
  const headersAfterDefault = (existing: HeadersInit) => {
    const response = new Response(null, { headers: existing });
    setDefaultCacheHeaders(reportOf({ vary: ["accept-language"] }), response);
    return Object.fromEntries(response.headers);
  };

  test("sets Cache-Control and Vary from the report", () => {
    expect(headersAfterDefault({})).toEqual({ "cache-control": "public, max-age=0, s-maxage=60", vary: "Accept-Language" });
  });

  test("a Cache-Control of the app stays, and Vary only gets what is missing", () => {
    expect(headersAfterDefault({ "Cache-Control": "no-cache", Vary: "Origin, accept-language" })).toEqual({
      "cache-control": "no-cache",
      vary: "Origin, accept-language",
    });
  });
});

describe("httpCacheHeaders({ setCacheHeaders })", () => {
  const appWith = (setCacheHeaders: SetCacheHeaders) => {
    const app = new Hono();
    app.use(requestScope());
    app.use(httpCacheHeaders({ setCacheHeaders }));
    return app;
  };

  test("gets the whole report and the response that goes out", async () => {
    const setCacheHeaders = vi.fn<SetCacheHeaders>((report, { headers }) => {
      headers.set("Cache-Control", formatCacheControl(cacheControlFromReport(report)));
      for (const name of report.vary) headers.append("Vary", name);
      headers.set("xkey", report.tags.join(" "));
      headers.delete("x-own");
    });
    const app = appWith(setCacheHeaders);
    app.get("/", (c) => {
      addCacheTags(["a", "b"]);
      limitCacheLifetime({ maxAgeSeconds: 60 });
      getRequestHeader("accept-language");
      c.header("cache-control", "public, s-maxage=9999");
      c.header("vary", "Origin");
      c.header("x-own", "yes");
      return c.text("x");
    });
    const response = await app.request("/");
    expect(setCacheHeaders).toHaveBeenCalledWith(
      expect.objectContaining({ isComplete: true, tags: ["a", "b"], maxAgeSeconds: 60 }),
      expect.objectContaining({ status: 200 }),
    );
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    expect(response.headers.get("vary")).toBe("Origin, accept-language");
    expect(response.headers.get("xkey")).toBe("a b");
    expect(response.headers.has("x-own")).toBe(false);
  });

  test("the shortest of two lifetimes, and a shorter one for a 404; the body still reaches the visitor", async () => {
    const app = appWith((report, { status, headers }) => {
      const existing = parseCacheControl(headers.get("Cache-Control"));
      const reported = cacheControlFromReport(report);
      const longest = status === 404 ? 10 : (existing["s-maxage"] ?? Infinity);
      headers.set("Cache-Control", formatCacheControl({ ...reported, "s-maxage": Math.min(longest, reported["s-maxage"] ?? 0) }));
    });
    const page = (path: string, cacheControl?: string, status: 200 | 404 = 200) =>
      app.get(path, (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), cacheControl && c.header("cache-control", cacheControl), c.text("body", status)));
    page("/longer", "public, s-maxage=9999");
    page("/shorter", "public, s-maxage=30");
    page("/none");
    page("/missing", undefined, 404);
    page("/private", "private");
    const cacheControlOfPath = async (path: string) => (await app.request(path)).headers.get("cache-control");
    expect(await cacheControlOfPath("/longer")).toBe("public, max-age=0, s-maxage=60");
    expect(await cacheControlOfPath("/shorter")).toBe("public, max-age=0, s-maxage=30");
    expect(await cacheControlOfPath("/none")).toBe("public, max-age=0, s-maxage=60");
    expect(await cacheControlOfPath("/missing")).toBe("public, max-age=0, s-maxage=10");
    expect(await cacheControlOfPath("/private")).toBe("private, no-store, s-maxage=0");
    expect(await (await app.request("/missing")).text()).toBe("body");
  });

  test("a function that does nothing: the response stays as the handler made it, also a redirect with its cookies", async () => {
    const app = appWith(() => {});
    app.get("/own", (c) => (getRequestHeader("accept-language"), c.header("cache-control", "private, max-age=5"), c.text("x")));
    app.get("/redirect", () => {
      const response = new Response(null, { status: 302, headers: { location: "/own" } });
      for (const cookie of ["a=1", "b=2"]) response.headers.append("set-cookie", cookie);
      return response;
    });
    const own = await app.request("/own");
    expect(own.headers.get("cache-control")).toBe("private, max-age=5");
    expect(own.headers.has("vary")).toBe(false);
    const redirect = await app.request("/redirect");
    expect(redirect.status).toBe(302);
    expect(redirect.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  test("a 204 has no body, and headers that cannot be changed are no problem", async () => {
    const app = appWith((_report, { headers }) => headers.set("xkey", "set"));
    app.get("/empty", (c) => c.body(null, 204));
    app.get("/redirect", () => Response.redirect("https://example.com/", 301));
    for (const [path, status] of [["/empty", 204], ["/redirect", 301]] as const) {
      const response = await app.request(path);
      expect(response.status).toBe(status);
      expect(response.headers.get("xkey")).toBe("set");
    }
  });

  test("an async function is awaited", async () => {
    const app = appWith(async (_report, { headers }) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      headers.set("xkey", "later");
    });
    app.get("/", (c) => c.text("x"));
    expect((await app.request("/")).headers.get("xkey")).toBe("later");
  });

  test("standard: the Vary of the handler gets the reported names, also on a private response", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = new Hono();
    app.use(requestScope());
    app.use(httpCacheHeaders());
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), getRequestHeader("accept-language"), c.text("x")));
    app.get("/own", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), getRequestHeader("accept-language"), c.header("vary", "X-Language"), c.text("x")));
    app.get("/private", (c) => (getRequestHeader("accept-language"), c.header("cache-control", "private, max-age=5"), c.text("x")));
    expect((await app.request("/")).headers.get("vary")).toBe("Accept-Language");
    expect((await app.request("/own")).headers.get("vary")).toBe("X-Language, Accept-Language");
    const own = await app.request("/private");
    expect(own.headers.get("vary")).toBe("Accept-Language");
    expect(own.headers.get("cache-control")).toBe("private, max-age=5");
  });

  test("a private of the app: not cacheable in the report, so a function that forgets it cannot make the response public", async () => {
    const app = appWith((report, { headers }) => headers.set("Cache-Control", formatCacheControl(cacheControlFromReport(report))));
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), c.header("cache-control", "private"), c.text("x")));
    expect((await app.request("/")).headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("warnAboutCacheReportWithoutHeader()", () => {
  const checkAfter = (request: Request, report: () => void, handlerHeaders?: HeadersInit) =>
    runInRequestScope(request, () => {
      report();
      warnAboutCacheReportWithoutHeader(getCurrentRequestScope()!, new Headers(handlerHeaders));
    });

  test("a report without httpCacheHeaders() and without a Cache-Control of the handler: a warning in dev, once per path", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkAfter(new Request("https://example.com/account"), reportCachePrivate);
    checkAfter(new Request("https://example.com/account?tab=orders"), reportCachePrivate);
    checkAfter(new Request("https://example.com/code", { method: "HEAD" }), reportCacheNoStore);
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      expect.stringContaining("/account: reportCachePrivate() without httpCacheHeaders()"),
      expect.stringContaining("/code: reportCacheNoStore() without httpCacheHeaders()"),
    ]);
  });

  test("not under httpCacheHeaders(), and not for the error page after its handler threw", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await runInRequestScope(new Request("https://example.com/under"), async () => {
      const inProgress = await startHttpCacheHeaders();
      reportCachePrivate();
      warnAboutCacheReportWithoutHeader(getCurrentRequestScope()!, new Headers());
      inProgress.abandon();
      warnAboutCacheReportWithoutHeader(getCurrentRequestScope()!, new Headers());
    });
    expect(warn).not.toHaveBeenCalled();
  });

  test("not with a Cache-Control of the handler, for a POST, or without a report", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkAfter(new Request("https://example.com/own"), reportCacheNoStore, { "Cache-Control": "private, no-store" });
    checkAfter(new Request("https://example.com/form", { method: "POST" }), reportCacheNoStore);
    checkAfter(new Request("https://example.com/article"), () => limitCacheLifetime({ maxAgeSeconds: 60 }));
    expect(warn).not.toHaveBeenCalled();
  });
});
