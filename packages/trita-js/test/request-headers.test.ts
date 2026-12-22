import { Hono } from "hono";
import { afterEach, describe, expect, test, vi } from "vitest";
import { httpCacheHeaders } from "../src/adapters/hono/http-cache-headers.ts";
import { requestScope } from "../src/adapters/hono/request-scope.ts";
import { getRequestCookie, getRequestHeader } from "../src/request-headers.ts";
import { createEmptyCacheReport, getCurrentRequestScope, limitCacheLifetime, runInRequestScope, runWithOwnCacheReport } from "../src/request-scope.ts";
import { getRequestUrl } from "../src/url.server.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const reportedVaryOf = () => [...getCurrentRequestScope()!.cacheReport.vary];

describe("getRequestUrl()", () => {
  test("the URL of the request, a new object every time, and nothing in Vary", () => {
    runInRequestScope(new Request("https://example.com/articles?page=2"), () => {
      getRequestUrl().searchParams.set("page", "3");
      expect(getRequestUrl().href).toBe("https://example.com/articles?page=2");
      expect(reportedVaryOf()).toEqual([]);
    });
  });

  test("outside the request scope, and inside cacheResult(): an error", () => {
    expect(() => getRequestUrl()).toThrow(/getRequestUrl\(\): only inside the request scope/);
    runInRequestScope(new Request("https://example.com/"), () => {
      runWithOwnCacheReport(createEmptyCacheReport(), () => {
        expect(() => getRequestUrl()).toThrow(/getRequestUrl\(\) inside cacheResult\(\)/);
      });
    });
  });
});

describe("getRequestHeader()", () => {
  test("the value as Headers.get() gives it, and the name in the reported Vary, once and in lowercase", () => {
    const request = new Request("https://example.com/", { headers: { "accept-language": "nl" } });
    runInRequestScope(request, () => {
      expect(getRequestHeader("Accept-Language")).toBe("nl");
      expect(getRequestHeader("accept-language")).toBe("nl");
      expect(getRequestHeader("x-missing")).toBeNull();
      expect(reportedVaryOf()).toEqual(["accept-language", "x-missing"]);
    });
  });

  test("Host is already in the key of every cache: no Vary", () => {
    runInRequestScope(new Request("https://example.com/", { headers: { host: "example.com" } }), () => {
      getRequestHeader("host");
      expect(reportedVaryOf()).toEqual([]);
    });
  });

  test("cookie: refers to getRequestCookie()", () => {
    runInRequestScope(new Request("https://example.com/"), () => {
      expect(() => getRequestHeader("Cookie")).toThrow(/getRequestCookie\(name\)/);
    });
  });

  test("outside the request scope, and inside cacheResult(): an error", () => {
    expect(() => getRequestHeader("accept-language")).toThrow(/only inside the request scope/);
    runInRequestScope(new Request("https://example.com/"), () => {
      runWithOwnCacheReport(createEmptyCacheReport(), () => {
        expect(() => getRequestHeader("accept-language")).toThrow(/inside cacheResult\(\)/);
      });
    });
  });
});

describe("getRequestCookie()", () => {
  const requestWith = (cookie: string) => new Request("https://example.com/", { headers: { cookie } });

  test("the value of the cookie, without quotes and percent-decoded, and Vary: Cookie", () => {
    runInRequestScope(requestWith('_ga=1; theme=dark; name="J%C3%BCrgen"'), () => {
      expect(getRequestCookie("theme")).toBe("dark");
      expect(getRequestCookie("name")).toBe("Jürgen");
      expect(reportedVaryOf()).toEqual(["cookie"]);
    });
  });

  test("a cookie the request does not have: null", () => {
    runInRequestScope(requestWith("_ga=1"), () => expect(getRequestCookie("theme")).toBeNull());
  });

});

describe("under httpCacheHeaders()", () => {
  const darkTheme = { headers: { cookie: "theme=dark; _ga=1" } };

  test("a page that read a cookie: its s-maxage and Vary: Cookie, like any cacheable page", async () => {
    const app = new Hono();
    app.use(requestScope());
    app.use(httpCacheHeaders());
    app.get("/", (c) => (limitCacheLifetime({ maxAgeSeconds: 60 }), c.text(`theme ${getRequestCookie("theme")}`)));
    const response = await app.request("/", darkTheme);
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(await response.text()).toBe("theme dark");
  });

  test("{ reportVary: false }: the value, and Vary only as the app set it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = new Hono();
    app.use(requestScope());
    app.use(httpCacheHeaders());
    app.get("/", (c) => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      c.header("vary", "X-Theme");
      const language = getRequestHeader("accept-language", { reportVary: false });
      return c.text(`theme ${getRequestCookie("theme", { reportVary: false })}, language ${language}`);
    });
    const response = await app.request("/", { headers: { ...darkTheme.headers, "accept-language": "nl" } });
    expect(await response.text()).toBe("theme dark, language nl");
    expect(response.headers.get("vary")).toBe("X-Theme");
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    expect(warn).not.toHaveBeenCalled();
  });

  test("a header read while the body streams: added to the Vary of the app, or a warning in dev when setCacheHeaders leaves it out", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = new Hono();
    app.use(requestScope());
    app.use("/", httpCacheHeaders());
    app.use("/own", httpCacheHeaders({ setCacheHeaders: (_report, { headers }) => headers.set("Cache-Control", "public, s-maxage=60") }));
    app.on("GET", ["/", "/own"], () => {
      limitCacheLifetime({ maxAgeSeconds: 60 });
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode(getRequestHeader("accept-language")!));
          controller.close();
        },
      });
      return new Response(body, { headers: { vary: "Origin" } });
    });
    const response = await app.request("/", { headers: { "accept-language": "nl" } });
    expect(await response.text()).toBe("nl");
    expect(response.headers.get("vary")).toBe("Origin, Accept-Language");
    expect(warn).not.toHaveBeenCalled();
    const own = await app.request("/own", { headers: { "accept-language": "nl" } });
    expect(own.headers.get("vary")).toBe("Origin");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/Vary misses Accept-Language/));
  });
});
