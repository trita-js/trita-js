import { createHash } from "node:crypto";
import { createElement, Suspense, ViewTransition } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createCache } from "../src/cache/result-cache.ts";
import { reportCacheHeaderContradictions } from "../src/cache/cache-header-contradictions.ts";
import { snapshotOf } from "../src/cache/cache-headers.ts";
import { createMemoryStore } from "../src/cache/memory-store.ts";
import {
  addCspHashOfText,
  addCspSrc,
  cspHashOfText,
  extendCsp,
  formatCsp,
  parseCsp,
  setDefaultCspHeaders,
  startCsp,
  warnAboutLongCspHeader,
  type Csp,
  type SetCspHeaders,
  type CspDirectiveForSrc,
} from "../src/csp.ts";
import { getCurrentRequestScope, runInRequestScope } from "../src/request-scope.ts";

const sha256 = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
const addedOf = (directive: CspDirectiveForSrc) => [...(getCurrentRequestScope()!.cspSourcesOfThisPage.get(directive) ?? [])];
const inRequest = <Result,>(work: () => Result) => runInRequestScope(new Request("https://example.com/"), work);
/** The header for this policy with these sources added. */
const headerOf = (policy: Csp, added: Csp) => formatCsp(extendCsp(policy, added));

describe("cspHashOfText()", () => {
  test("of the text as the browser reads it: \\r\\n and \\r become \\n", () => {
    expect(cspHashOfText("a;\r\nb;\rc;")).toBe(sha256("a;\nb;\nc;"));
    expect(cspHashOfText("a;\nb;")).toBe(sha256("a;\nb;"));
  });
});

describe("addCspHashOfText()", () => {
  test("the hash of the text goes to script-src or style-src, once", () => {
    inRequest(() => {
      addCspHashOfText("script-src", "window.a = 1;");
      addCspHashOfText("script-src", "window.a = 1;");
      addCspHashOfText("style-src", "h1 { color: red; }");
      expect(addedOf("script-src")).toEqual([sha256("window.a = 1;")]);
      expect(addedOf("style-src")).toEqual([sha256("h1 { color: red; }")]);
    });
  });

  test("text that would end the element early: refused, whatever its case", () => {
    inRequest(() => {
      expect(() => addCspHashOfText("script-src", "a('</SCRIPT><img>')")).toThrow(/<\/script/);
      expect(() => addCspHashOfText("style-src", "h1{}</Style><img>")).toThrow(/<\/style/);
      expect(addedOf("script-src")).toEqual([]);
      expect(addedOf("style-src")).toEqual([]);
    });
  });

  test("a hash instead of text: refused, Trita.js would hash it again and the element would be blocked", () => {
    inRequest(() => {
      for (const hash of [cspHashOfText("window.a = 1;"), cspHashOfText("window.a = 1;").slice(1, -1), "'sha384-abc+/def=='", " 'sha512-abc_-def' "]) {
        expect(() => addCspHashOfText("script-src", hash)).toThrow(/give the text of the element, not its hash/);
      }
      expect(addedOf("script-src")).toEqual([]);
      // Text that only starts like a hash is text.
      addCspHashOfText("script-src", "'sha256-abc'; window.a = 1;");
      expect(addedOf("script-src")).toHaveLength(1);
    });
  });

  test("outside a request: nothing happens", () => {
    expect(() => addCspHashOfText("script-src", "window.a = 1;")).not.toThrow();
  });

  test("inside cacheResult(): refused, also for addCspSrc()", async () => {
    const cache = createCache({ store: createMemoryStore(), version: "test" });
    const readInline = cache.cacheResult(async () => addCspHashOfText("script-src", "window.a = 1;"), { keyPrefix: "inline" });
    const readSource = cache.cacheResult(async () => addCspSrc("frame-src", "https://video.example.com/a"), { keyPrefix: "source" });
    await inRequest(async () => {
      await expect(readInline()).rejects.toThrow(/addCspHashOfText\("script-src"\) inside cacheResult\(\)/);
      await expect(readSource()).rejects.toThrow(/addCspSrc\("frame-src"\) inside cacheResult\(\)/);
      expect(addedOf("script-src")).toEqual([]);
      expect(addedOf("frame-src")).toEqual([]);
    });
  });
});

describe("addCspSrc()", () => {
  test("that exact file: without query and hash, ; and , encoded; a URL that ends in / stays a prefix", () => {
    inRequest(() => {
      addCspSrc("frame-src", "https://video.example.com/embed/1?rel=0#top");
      addCspSrc("frame-src", "https://video.example.com/a;b,c");
      addCspSrc("img-src", "https://media.example.com/");
      expect(addedOf("frame-src")).toEqual(["https://video.example.com/embed/1", "https://video.example.com/a%3Bb%2Cc"]);
      expect(addedOf("img-src")).toEqual(["https://media.example.com/"]);
    });
  });

  test("http:, such as a CMS on localhost in dev", () => {
    inRequest(() => {
      addCspSrc("img-src", "http://localhost:9000/a.jpg");
      expect(addedOf("img-src")).toEqual(["http://localhost:9000/a.jpg"]);
    });
  });

  test("a path on the site itself: 'self'", () => {
    inRequest(() => {
      addCspSrc("frame-src", "/embeds/map");
      expect(addedOf("frame-src")).toEqual(["'self'"]);
    });
  });

  test("connect-src also takes wss: and ws:, the others not", () => {
    inRequest(() => {
      addCspSrc("connect-src", "wss://chat.example.com/socket");
      addCspSrc("connect-src", "ws://localhost:9000/socket");
      expect(addedOf("connect-src")).toEqual(["wss://chat.example.com/socket", "ws://localhost:9000/socket"]);
      expect(() => addCspSrc("script-src", "wss://chat.example.com/socket")).toThrow(/only a URL with https:, http:/);
    });
  });

  test.each(["'unsafe-inline'", "*", "data:text/javascript,alert(1)", "blob:https://example.com/1", "//cdn.example.com/a.js", "cdn.example.com/a.js"])(
    "%s: refused, so that it cannot widen the policy",
    (source) => {
      inRequest(() => {
        expect(() => addCspSrc("script-src", source)).toThrow(/only a URL with https:, http:/);
        expect(addedOf("script-src")).toEqual([]);
      });
    },
  );
});

describe("startCsp()", () => {
  const html = (headers: Record<string, string> = {}) =>
    new Response("<p>", { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Set-Cookie": "a=1", ...headers } });

  test("in dev only reported, with what the page added in between; status and headers stay", async () => {
    const response = await inRequest(async () => {
      const inProgress = startCsp({ policy: { "script-src": ["'self'"] } });
      addCspHashOfText("script-src", "a;");
      return inProgress.complete(html());
    });
    expect(response.headers.get("content-security-policy-report-only")).toBe(`script-src 'self' ${sha256("a;")} 'unsafe-eval'`);
    expect(response.headers.has("content-security-policy")).toBe(false);
    expect(response.status).toBe(404);
    expect(response.headers.getSetCookie()).toEqual(["a=1"]);
    expect(await response.text()).toBe("<p>");
  });

  test.each([
    ["JSON", Response.json({})],
    ["a redirect", Response.redirect("https://example.com/")],
  ])("%s: the response stays as it is", async (_name, response) => {
    expect(await inRequest(() => startCsp({ policy: { "script-src": ["'self'"] } }).complete(response))).toBe(response);
  });

  const completed = (policy: Csp, headers: Record<string, string>) => inRequest(() => startCsp({ policy }).complete(html(headers)));

  describe("a policy that is on the response already", () => {
    beforeEach(() => vi.stubEnv("DEV", false));
    afterEach(() => vi.unstubAllEnvs());

    test("its directives stay, and the missing ones are added", async () => {
      const response = await completed(
        { "script-src": ["'self'", "https://chat.example.com"], "object-src": ["'none'"] },
        { "Content-Security-Policy": "Script-Src 'self'; frame-ancestors https://cms.example.com; script-src *;" },
      );
      expect(response.headers.get("content-security-policy")).toBe("script-src 'self'; frame-ancestors https://cms.example.com; object-src 'none'");
    });

    test("it gets what the page added", async () => {
      const response = await inRequest(() => {
        const inProgress = startCsp({ policy: {} });
        addCspHashOfText("script-src", "a;");
        return inProgress.complete(html({ "Content-Security-Policy": "default-src 'self'" }));
      });
      expect(response.headers.get("content-security-policy")).toBe(`default-src 'self'; script-src 'self' ${sha256("a;")}`);
    });

    test("two policies: the browser applies both, so both are completed", async () => {
      const response = await completed({ "object-src": ["'none'"] }, { "Content-Security-Policy": "img-src 'self', font-src 'self'" });
      expect(response.headers.get("content-security-policy")).toBe("img-src 'self'; object-src 'none', font-src 'self'; object-src 'none'");
    });

    test("a report-only policy of the app is a separate one, and stays", async () => {
      const response = await completed({ "object-src": ["'none'"] }, { "Content-Security-Policy-Report-Only": "img-src 'self'" });
      expect(response.headers.get("content-security-policy")).toBe("object-src 'none'");
      expect(response.headers.get("content-security-policy-report-only")).toBe("img-src 'self'");
    });
  });

  test("in dev a policy of the app is only reported too", async () => {
    const response = await completed({ "object-src": ["'none'"] }, { "Content-Security-Policy": "img-src 'self'" });
    expect(response.headers.has("content-security-policy")).toBe(false);
    expect(response.headers.get("content-security-policy-report-only")).toBe("img-src 'self'; object-src 'none'");
  });

  test("one inside another, in dev: the outer adds the directives that the inner does not have", async () => {
    const response = await inRequest(async () => {
      const outer = startCsp({ policy: { "script-src": ["'self'"] } });
      const inner = startCsp({ policy: { "img-src": ["'self'"] } });
      return outer.complete(await inner.complete(html()));
    });
    expect(response.headers.get("content-security-policy-report-only")).toBe("img-src 'self'; script-src 'self' 'unsafe-eval'");
  });

  test("outside the request scope: a clear error", () => {
    expect(() => startCsp({ policy: {} })).toThrow("only works inside the request scope");
  });

  test("a nonce in the policy of a page for a shared cache: a warning, before the header is on the response", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    inRequest(() => {
      startCsp({ policy: { "script-src": ["'nonce-abc'"] } });
      const { cacheReport } = getCurrentRequestScope()!;
      reportCacheHeaderContradictions(cacheReport, snapshotOf(cacheReport, { isComplete: true }), new Headers({ "Cache-Control": "public, s-maxage=60" }));
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("every visitor would get the same nonce"));
    warn.mockRestore();
  });
});

describe("setDefaultCspHeaders()", () => {
  const sources: Csp = { "script-src": ["'sha256-a'"] };

  test("the policy with the sources of the page; a directive of the response stays", () => {
    const response = new Response(null, { headers: { "Content-Security-Policy": "img-src 'none'" } });
    setDefaultCspHeaders({ policy: { "script-src": ["'self'"], "img-src": ["'self'"] }, sources }, response);
    expect(parseCsp(response.headers.get("Content-Security-Policy")!)).toEqual({
      "img-src": ["'none'"],
      "script-src": ["'self'", "'sha256-a'"],
    });
  });

  test("next to a stricter policy that only reports: both get the sources, and neither replaces the other", () => {
    const response = new Response();
    setDefaultCspHeaders({ policy: { "script-src": ["'self'"] }, sources }, response);
    response.headers.set("Content-Security-Policy-Report-Only", headerOf({ "default-src": ["'self'"] }, sources));
    expect(response.headers.get("Content-Security-Policy")).toBe("script-src 'self' 'sha256-a'");
    expect(response.headers.get("Content-Security-Policy-Report-Only")).toBe("default-src 'self'; script-src 'self' 'sha256-a'");
  });
});

describe("startCsp() with setCspHeaders", () => {
  const html = (headers: Record<string, string> = {}) => new Response("<p>", { headers: { "Content-Type": "text/html", ...headers } });
  const policy: Csp = { "default-src": ["'self'"] };
  const completed = (setCspHeaders: SetCspHeaders, response = html()) =>
    inRequest(() => {
      const inProgress = startCsp({ policy, setCspHeaders });
      addCspSrc("img-src", "https://b.example.com/");
      addCspSrc("img-src", "https://a.example.com/");
      return inProgress.complete(response);
    });
  const setCompleteHeader: SetCspHeaders = (report, { headers }) =>
    headers.set("Content-Security-Policy", formatCsp(extendCsp(report.policy, report.sources)));
  const completeHeader = "default-src 'self'; img-src 'self' https://a.example.com/ https://b.example.com/";

  describe("in production", () => {
    beforeEach(() => vi.stubEnv("DEV", false));
    afterEach(() => vi.unstubAllEnvs());

    test("gets the policy and the sources of the page, sorted, and only what it sets goes out", async () => {
      const setCspHeaders = vi.fn<SetCspHeaders>(async (report, response) => {
        await Promise.resolve();
        response.headers.set("Content-Security-Policy-Report-Only", formatCsp(extendCsp(report.policy, report.sources)));
      });
      const response = await completed(setCspHeaders);
      expect(setCspHeaders).toHaveBeenCalledWith(
        { policy, sources: { "img-src": ["https://a.example.com/", "https://b.example.com/"] } },
        expect.objectContaining({ status: 200 }),
      );
      expect(response.headers.get("content-security-policy-report-only")).toBe(completeHeader);
      expect(response.headers.has("content-security-policy")).toBe(false);
      expect(await response.text()).toBe("<p>");
    });

    test("a policy that is on the response already: nothing happens to it before or after", async () => {
      const response = await completed(() => {}, html({ "Content-Security-Policy": "img-src *" }));
      expect(response.headers.get("content-security-policy")).toBe("img-src *");
    });

    test("not for a response that is not HTML", async () => {
      const setCspHeaders = vi.fn();
      await completed(setCspHeaders, Response.json({}));
      expect(setCspHeaders).not.toHaveBeenCalled();
    });
  });

  test("in dev the header it sets is only reported, and one inside another reads it under its real name", async () => {
    const response = await inRequest(async () => {
      const outer = startCsp({ policy: {}, setCspHeaders: (_report, { headers }) => headers.set("Content-Security-Policy", `${headers.get("Content-Security-Policy")}; object-src 'none'`) });
      const inner = startCsp({ policy: { "script-src": ["'self'"] } });
      return outer.complete(await inner.complete(html()));
    });
    expect(response.headers.get("content-security-policy-report-only")).toBe("script-src 'self' 'unsafe-eval'; object-src 'none'");
    expect(response.headers.has("content-security-policy")).toBe(false);
  });

  test("in dev a warning when it forgets what the page needs, once per path", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const setHeader = (value: string): SetCspHeaders => (_report, { headers }) => headers.set("Content-Security-Policy", value);
    await completed(setCompleteHeader);
    // Allowed in another way, or without a directive that decides about images.
    for (const value of ["img-src *", "img-src https:", "script-src 'self'"]) await completed(setHeader(value));
    expect(warn).not.toHaveBeenCalled();
    await completed(setHeader("default-src 'self'"));
    await completed(setHeader("default-src 'self'"));
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("blocks what the page needs: img-src https://a.example.com/, img-src https://b.example.com/."));
    warn.mockRestore();
  });
});

describe("the warning in dev knows how a browser reads a source", () => {
  const isWarnedAbout = async (allowed: string, directive: "img-src" | "connect-src", url: string) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // A path of its own, because the warning comes once per path.
    await runInRequestScope(new Request(`https://example.com/${encodeURIComponent(`${allowed} ${url}`)}`), () => {
      const inProgress = startCsp({
        policy: {},
        setCspHeaders: (_report, { headers }) => headers.set("Content-Security-Policy", `${directive} ${allowed}`),
      });
      addCspSrc(directive, url);
      return inProgress.complete(new Response("<p>", { headers: { "Content-Type": "text/html" } }));
    });
    const isWarned = warn.mock.calls.length > 0;
    warn.mockRestore();
    return isWarned;
  };

  test.each([
    ["https://*.example.com", "https://cdn.example.com/a.png"],
    ["cdn.example.com", "https://cdn.example.com/a.png"],
    ["*.example.com", "https://a.b.example.com/a.png"],
    ["http://cdn.example.com", "https://cdn.example.com/a.png"],
    ["HTTPS://CDN.example.com", "https://cdn.example.com/a.png"],
    ["https://cdn.example.com:*", "https://cdn.example.com:8443/a.png"],
    ["https://cdn.example.com:443", "https://cdn.example.com/a.png"],
    ["https://cdn.example.com/images/", "https://cdn.example.com/images/a.png"],
    ["'self' https:", "https://cdn.example.com/a.png"],
  ])("%s allows %s", async (allowed, url) => {
    expect(await isWarnedAbout(allowed, "img-src", url)).toBe(false);
  });

  test.each([
    ["https://*.example.com", "https://example.com/a.png"],
    ["https://cdn.example.com", "https://cdn.example.com.evil.example/a.png"],
    ["https://cdn.example.com", "http://cdn.example.com/a.png"],
    ["https://cdn.example.com", "https://cdn.example.com:8443/a.png"],
    ["https://cdn.example.com/images", "https://cdn.example.com/images/a.png"],
    ["'self'", "https://cdn.example.com/a.png"],
    ["'none'", "https://cdn.example.com/a.png"],
  ])("%s does not allow %s", async (allowed, url) => {
    expect(await isWarnedAbout(allowed, "img-src", url)).toBe(true);
  });

  test("ws: also allows wss:, and https: does not", async () => {
    expect(await isWarnedAbout("ws:", "connect-src", "wss://live.example.com/")).toBe(false);
    expect(await isWarnedAbout("https:", "connect-src", "wss://live.example.com/")).toBe(true);
  });
});

describe("parseCsp()", () => {
  test("names in lowercase, the first of a repeated directive, and {} without a header", () => {
    expect(parseCsp("Script-Src 'self'  https://a.example.com; ;script-src *; upgrade-insecure-requests")).toEqual({
      "script-src": ["'self'", "https://a.example.com"],
      "upgrade-insecure-requests": [],
    });
    expect(parseCsp(null)).toEqual({});
  });
});

describe("extendCsp() and formatCsp(): how the sources of the page go into the policy", () => {
  test("the policy as the app wrote it, in its order; a directive without sources is only its name", () => {
    expect(headerOf({ "script-src": ["'self'"], "upgrade-insecure-requests": [], "base-uri": ["'none'"] }, {})).toBe(
      "script-src 'self'; upgrade-insecure-requests; base-uri 'none'",
    );
  });

  test("a directive in the policy: the sources added, once", () => {
    expect(headerOf({ "img-src": ["'self'"] }, { "img-src": ["https://a.example.com/", "https://b.example.com/", "'self'"] })).toBe(
      "img-src 'self' https://a.example.com/ https://b.example.com/",
    );
  });

  test("a list that was only 'none': the keyword makes way", () => {
    expect(headerOf({ "frame-src": ["'none'"] }, { "frame-src": ["https://video.example.com/1"] })).toBe("frame-src https://video.example.com/1");
  });

  test("missing, with default-src: made from default-src, so that what that allowed stays", () => {
    expect(headerOf({ "default-src": ["'self'"] }, { "img-src": ["https://cdn.example.com/"] })).toBe(
      "default-src 'self'; img-src 'self' https://cdn.example.com/",
    );
  });

  test("frame-src falls back to child-src before default-src; worker-src to child-src, then script-src", () => {
    expect(headerOf({ "default-src": ["'self'"], "child-src": ["https://child.example.com/"] }, { "frame-src": ["https://video.example.com/1"] })).toBe(
      "default-src 'self'; child-src https://child.example.com/; frame-src https://child.example.com/ https://video.example.com/1",
    );
    expect(headerOf({ "default-src": ["'none'"], "script-src": ["'self'"] }, { "worker-src": ["https://worker.example.com/w.js"] })).toBe(
      "default-src 'none'; script-src 'self'; worker-src 'self' https://worker.example.com/w.js",
    );
  });

  test("missing, without a fallback: nothing added, a new directive would allow less", () => {
    expect(headerOf({ "script-src": ["'self'"] }, { "img-src": ["https://cdn.example.com/"], "form-action": ["https://forms.example.com/"] })).toBe(
      "script-src 'self'",
    );
  });

  test("script-src and style-src also go to their -elem variant, which the browser reads for elements", () => {
    expect(headerOf({ "script-src-elem": ["'self'"], "default-src": ["'self'"] }, { "script-src": ["'sha256-a'"] })).toBe(
      "script-src-elem 'self' 'sha256-a'; default-src 'self'; script-src 'self' 'sha256-a'",
    );
    // Without script-src or default-src, only the -elem variant: script-src would allow less.
    expect(headerOf({ "script-src-elem": ["'self'"] }, { "script-src": ["'sha256-a'"] })).toBe("script-src-elem 'self' 'sha256-a'");
  });

  test("a hash next to 'unsafe-inline' is left out: it would switch 'unsafe-inline' off for everything else inline", () => {
    expect(headerOf({ "script-src": ["'self'", "'unsafe-inline'"] }, { "script-src": ["'sha256-a'"] })).toBe("script-src 'self' 'unsafe-inline'");
    expect(headerOf({ "style-src": ["'self'", "'unsafe-inline'"] }, { "style-src": ["'sha256-a'", "https://fonts.example.com/"] })).toBe(
      "style-src 'self' 'unsafe-inline' https://fonts.example.com/",
    );
    // From the fallback, and in the -elem variant.
    expect(headerOf({ "default-src": ["'self'", "'unsafe-inline'"] }, { "script-src": ["'sha256-a'"] })).toBe(
      "default-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'",
    );
    expect(headerOf({ "script-src": ["'self'"], "script-src-elem": ["'unsafe-inline'"] }, { "script-src": ["'sha256-a'"] })).toBe(
      "script-src 'self' 'sha256-a'; script-src-elem 'unsafe-inline'",
    );
    // A hash or nonce of the app has switched 'unsafe-inline' off already: then the page needs its own hash.
    expect(headerOf({ "script-src": ["'unsafe-inline'", "'sha256-b'"] }, { "script-src": ["'sha256-a'"] })).toBe(
      "script-src 'unsafe-inline' 'sha256-b' 'sha256-a'",
    );
  });
});

describe("warnAboutLongCspHeader()", () => {
  const avatars = Array.from({ length: 80 }, (_, index) => `https://avatars.example.com/users/${index}/avatar-large.png`);

  test("a header a proxy may refuse: once per path, with the directive that adds the most and how to shorten it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const header = headerOf({ "default-src": ["'self'"] }, { "img-src": avatars });
      warnAboutLongCspHeader(header, "/article/long");
      warnAboutLongCspHeader(header, "/article/long");
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]![0]);
      expect(message).toContain(`/article/long is ${Buffer.byteLength(header)} bytes`);
      expect(message).toContain("Most of it is img-src, with 81 sources");
      expect(message).toContain('addCspSrc("img-src", new URL(url).origin)');
    } finally {
      warn.mockRestore();
    }
  });

  test("hashes: the advice is about inline text, not about URLs", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hashes = Array.from({ length: 80 }, (_, index) => sha256(`script ${index}`));
      warnAboutLongCspHeader(headerOf({ "script-src": ["'self'"] }, { "script-src": hashes }), "/many-scripts");
      expect(String(warn.mock.calls[0]![0])).toContain("addCspHashOfText()");
    } finally {
      warn.mockRestore();
    }
  });

  test("a header of a normal length: nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      warnAboutLongCspHeader(headerOf({ "default-src": ["'self'"] }, { "img-src": avatars.slice(0, 5) }), "/article/short");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("in dev: a part that React shows with an inline script", () => {
  /** Rendered completely, as a page with a policy is. */
  const respondWithImage = async (pathname: string, imageProps: object, scriptSources: readonly string[]) => {
    const part = createElement(Suspense, { fallback: "Loading" }, createElement("img", { src: "/a.jpg", ...imageProps }));
    const html = await renderToReadableStream(
      createElement("html", null, createElement("body", null, createElement(ViewTransition, null, part))),
      { progressiveChunkSize: Infinity },
    );
    await html.allReady;
    return runInRequestScope(new Request(`https://example.com${pathname}`), async () =>
      (await startCsp({ policy: { "script-src": scriptSources } }).complete(new Response(html, { headers: { "content-type": "text/html" } }))).text(),
    );
  };

  test("an image inside <ViewTransition> and <Suspense>: one warning for the page, and the HTML stays whole", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await respondWithImage("/hidden", {}, ["'self'"])).toContain("$RC(");
      await respondWithImage("/hidden", {}, ["'self'"]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toMatch(/\/hidden: React shows a <Suspense> part with an inline script/);
    } finally {
      warn.mockRestore();
    }
  });

  test("an image that is lazy, or a policy that allows inline scripts: nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await respondWithImage("/lazy", { loading: "lazy" }, ["'self'"]);
      await respondWithImage("/unsafe-inline", {}, ["'self'", "'unsafe-inline'"]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
