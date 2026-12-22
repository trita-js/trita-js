import { describe, expect, test } from "vitest";
import { getRequestCookie } from "../src/request-headers.ts";
import { createEmptyCacheReport, getCurrentRequestScope, runInRequestScope, runWithOwnCacheReport } from "../src/request-scope.ts";
import { appendResponseCookies, setResponseCookie, type ResponseCookieOptions } from "../src/response-cookies.ts";

const inServerFunction = <Result>(work: () => Result, cookie = ""): Result =>
  runInRequestScope(new Request("https://example.com/", { headers: { cookie } }), () => {
    getCurrentRequestScope()!.isInServerFunction = true;
    return work();
  });

const setCookieHeaders = (): string[] => {
  const headers = new Headers();
  appendResponseCookies(headers);
  return headers.getSetCookie();
};

describe("setResponseCookie()", () => {
  test.each<[value: string, options: ResponseCookieOptions | undefined, header: string]>([
    ["dark", undefined, "theme=dark; Path=/"],
    ["a; b=ü", undefined, "theme=a%3B%20b%3D%C3%BC; Path=/"],
    ["", { maxAgeSeconds: 0 }, "theme=; Path=/; Max-Age=0"],
    ["dark", { maxAgeSeconds: 1.9 }, "theme=dark; Path=/; Max-Age=1"],
    [
      "dark",
      {
        path: "/shop",
        domain: "example.com",
        maxAgeSeconds: 60,
        expires: new Date(0),
        httpOnly: true,
        secure: true,
        sameSite: "None",
        partitioned: true,
      },
      "theme=dark; Path=/shop; Domain=example.com; Max-Age=60; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned",
    ],
  ])("%j with %j", (value, options, header) => {
    inServerFunction(() => {
      setResponseCookie("theme", value, options);
      expect(setCookieHeaders()).toEqual([header]);
    });
  });

  test("the same cookie again replaces it; another path is another cookie", () => {
    inServerFunction(() => {
      setResponseCookie("theme", "dark");
      setResponseCookie("theme", "light");
      setResponseCookie("theme", "blue", { path: "/shop" });
      expect(setCookieHeaders()).toEqual(["theme=light; Path=/", "theme=blue; Path=/shop"]);
    });
  });

  test("getRequestCookie() then gives the new value, and null for a removed cookie", () => {
    inServerFunction(() => {
      setResponseCookie("theme", "a; b=ü");
      expect(getRequestCookie("theme")).toBe("a; b=ü");
      setResponseCookie("theme", "", { maxAgeSeconds: 0 });
      expect(getRequestCookie("theme")).toBeNull();
      setResponseCookie("session", "", { expires: new Date(0) });
      expect(getRequestCookie("session")).toBeNull();
      expect(getRequestCookie("other")).toBe("1");
    }, "theme=light; session=abc; other=1");
  });

  test.each<[name: string, options: ResponseCookieOptions, message: RegExp]>([
    ["the me", {}, /name/],
    ["theme;", {}, /name/],
    ["theme", { path: "/; Domain=example.com" }, /path/],
    ["theme", { domain: "example.com\r\n" }, /domain/],
    ["theme", { maxAgeSeconds: Infinity }, /maxAgeSeconds/],
    ["theme", { sameSite: "None" }, /secure: true/],
    ["theme", { partitioned: true }, /secure: true/],
  ])("%j with %j: an error", (name, options, message) => {
    inServerFunction(() => expect(() => setResponseCookie(name, "dark", options)).toThrow(message));
  });

  test("outside a server function, and inside cacheResult(): an error", () => {
    expect(() => setResponseCookie("theme", "dark")).toThrow(/only in a server function/);
    runInRequestScope(new Request("https://example.com/"), () => {
      expect(() => setResponseCookie("theme", "dark")).toThrow(/only in a server function/);
    });
    inServerFunction(() => {
      runWithOwnCacheReport(createEmptyCacheReport(), () => {
        expect(() => setResponseCookie("theme", "dark")).toThrow(/inside cacheResult\(\)/);
      });
    });
  });
});
