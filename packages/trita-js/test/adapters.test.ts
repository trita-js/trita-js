import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { readPagePayloadPiece, type PagePayloadPiece } from "../src/client/shared-with-server.ts";
import { trita } from "../src/vite.ts";

/**
 * The contract that every adapter keeps: the same routes (test/adapter-fixtures/shared/pages.tsx), a
 * fixture of its own per base, and here the same checks on all of them. That way Trita.js behaves the same on
 * every base, and trita-js/client works with every base: the browser only sees this HTTP protocol.
 *
 * Every fixture is a production build, started as a real Node server, as in integration.test.ts.
 */
const ADAPTERS = ["hono", "fetch"] as const;
const BUILD_ID = "adapters";

const fixtureRoot = (adapter: string) => fileURLToPath(new URL(`./adapter-fixtures/${adapter}`, import.meta.url));

async function build(root: string) {
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
  // Like `vite build`: NODE_ENV production (Vitest sets "test", and then JSX becomes development JSX).
  const environment = { NODE_ENV: process.env.NODE_ENV, TRITA_BUILD_ID: process.env.TRITA_BUILD_ID };
  process.env.NODE_ENV = "production";
  process.env.TRITA_BUILD_ID = BUILD_ID;
  try {
    const builder = await createBuilder({
      root,
      mode: "production",
      configFile: false,
      logLevel: "error",
      plugins: [trita({ appModule: "app/server.tsx", productionServerModule: "app/production-server.ts" })],
    });
    await builder.buildApp();
  } finally {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Starts dist/rsc/server.js on a free port; returns the base URL, the process and what it logged so far. */
async function start(root: string): Promise<{ url: string; child: ChildProcess; log: () => string }> {
  // Without TEST (Vitest sets it) and CI (GitHub Actions does): otherwise srvx (the fetch fixture) prints no address, and
  // does not shut down gracefully.
  const { TEST: _test, CI: _ci, ...environment } = process.env;
  const child = spawn(process.execPath, [path.join(root, "dist/rsc/server.js")], {
    cwd: root, // the app serves its assets from ./dist/client, relative to where it starts
    env: { ...environment, PORT: "0", NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stderr!.on("data", (chunk) => (output += chunk));
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 15_000);
    child.stdout!.on("data", (chunk) => {
      output += chunk;
      const port = /http:\/\/localhost:(\d+)/.exec(output)?.[1];
      if (port) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${port}`);
      }
    });
    child.on("close", (code) => reject(new Error(`server stopped (${code}):\n${output}`)));
  });
  return { url, child, log: () => output };
}

describe.each(ADAPTERS)("adapter %s", (adapter) => {
  const root = fixtureRoot(adapter);
  let url: string;
  let child: ChildProcess | undefined;
  let log: () => string;
  let ids: Record<string, string>;

  beforeAll(async () => {
    await build(root);
    ({ url, child, log } = await start(root));
    ids = await (await fetch(url + "/server-function-ids")).json();
  }, 120_000);

  afterAll(() => {
    child?.kill("SIGTERM");
    rmSync(path.join(root, "dist"), { recursive: true, force: true });
  });

  const get = (pathname: string, headers?: Record<string, string>) => fetch(url + pathname, { redirect: "manual", headers });

  /** The way the browser calls a server function (trita-js/client/call-server-function.ts). */
  const callServerFunction = (id: string | undefined, body: string, headers: Record<string, string> = {}) =>
    fetch(url + "/_functions", {
      method: "POST",
      redirect: "manual",
      body,
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        origin: url,
        "x-trita-build": BUILD_ID,
        ...(id ? { "x-trita-server-function": id } : {}),
        ...headers,
      },
    });

  test("server components render with the Node build of React only", () => {
    const directory = path.join(root, "dist/rsc");
    const buildsOfReact = readdirSync(directory, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".js"))
      .flatMap((file) => readFileSync(path.join(directory, file), "utf8").match(/react-server-dom-webpack-server\.\w+/g) ?? []);
    expect([...new Set(buildsOfReact)]).toEqual(["react-server-dom-webpack-server.node"]);
  });

  test("a page without a policy: HTML with a client component, getRequestUrl() on both sides, useUrl(), and the slow part comes later in the stream", async () => {
    const response = await get("/streamed/");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    for await (const chunk of response.body!) chunks.push(decoder.decode(chunk));
    const html = chunks.join("");
    expect(html).toContain('"serverFunctionsPath":"/_functions"');
    expect(html).toContain("__tritaPagePayload");
    expect(html).toContain("Request path in a server component: /streamed/");
    expect(html).toContain("Request path in a client component: /streamed/");
    expect(html).toContain("Path that follows changes: /streamed/");
    expect(chunks[0]).toContain("Loading…");
    expect(chunks[0]).not.toContain("The slow part");
    expect(html).toContain("The slow part");
  });

  /** The RSC payload in the HTML, as the browser reads it (src/client/hydrate-document.ts). */
  const payloadIn = (html: string) =>
    Buffer.concat(
      [...html.matchAll(/<script type="application\/json" data-trita-payload>([\s\S]*?)<\/script>|\(self\.__tritaPagePayload\|\|=\[\]\)\.push\(([\s\S]*?)\)<\/script>/g)].map(
        (match) => readPagePayloadPiece(JSON.parse(match[1] ?? match[2]!) as PagePayloadPiece),
      ),
    );

  test.each(["/binary-prop", "/streamed/binary-prop"])("bytes as a prop of a client component, %s: whole in the payload", async (pathname) => {
    const html = await (await get(pathname)).text();
    expect(html).toContain("Bytes: 255 254 128");
    expect(payloadIn(html).includes(Buffer.from([0xff, 0xfe, 0x80]))).toBe(true);
  });

  test("a client that reads the shell late: the part that came in the meantime is whole, in the HTML and in the payload", async () => {
    const response = await get("/streamed/large");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const html = await response.text();
    expect(html.split("END-OF-PART")).toHaveLength(3);
    expect(html.endsWith("</body></html>")).toBe(true);
  }, 30_000);

  test("notFound() after reading a cookie, under the cache headers: the 404 page varies on the cookie", async () => {
    const response = await get("/missing-personal", { cookie: "theme=dark" });
    expect(response.status).toBe(404);
    expect(response.headers.get("vary")).toBe("Cookie");
    await response.text();
  });

  test("notFound() in the shell: 404 with the 404 page", async () => {
    const response = await get("/missing");
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("<h1>Not found</h1>");
  });

  test("an unknown path: 404 with the 404 page", async () => {
    const response = await get("/does-not-exist");
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("<h1>Not found</h1>");
  });

  test("an error in the shell: 500 with the error page", async () => {
    const response = await get("/broken");
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("<h1>Error</h1>");
  });

  test("an error with the response of another server as its cause: the error page, and nothing of that response", async () => {
    const response = await get("/upstream-error");
    expect(response.headers.getSetCookie()).toEqual([]);
    const html = await response.text();
    expect(html).toContain("<h1>Error</h1>");
    expect(html).not.toContain("secret of the CMS");
  });

  test("a server component with two cookies: both arrive", async () => {
    expect((await get("/part-with-cookies")).headers.getSetCookie()).toEqual(["a=1", "b=2"]);
  });

  test("an error after the handler set headers: the error page without them (no cache, no cookie)", async () => {
    const response = await get("/headers-then-broken");
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control") ?? "").not.toContain("s-maxage");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.text()).toContain("<h1>Error</h1>");
  });

  test.each(["/breaks-react/digest", "/streamed/breaks-react/digest"])("%s, where a part throws something that Trita.js cannot read: the page is complete, without that part", async (pathname) => {
    const response = await get(pathname);
    expect(response.status).toBe(200);
    expect(await response.text()).toMatch(/The shell[^]*<\/html>$/);
  }, 5000);

  test.each(["/breaks-react/then", "/breaks-react/write"])("%s, where React gives up on a page that does not stream: the error page, not a page without content", async (pathname) => {
    const response = await get(pathname);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain("<h1>Error</h1>");
  }, 5000);

  test.each(["/streamed/breaks-react/then", "/streamed/breaks-react/write"])("%s, where React gives up after the shell was sent: the response is cut off, instead of waiting forever", async (pathname) => {
    const response = await get(pathname);
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow("terminated");
    expect((await get("/")).status).toBe(200);
  }, 5000);

  /** What the error reporter of the fixture got for this path (pages.logReportedError). */
  const reportedErrors = (pathname: string) =>
    [...log().matchAll(/^reported (.*)$/gm)]
      .map((match) => JSON.parse(match[1]!) as { message: string; cause?: string; path: string; didRequestFail: boolean })
      .filter((reported) => reported.path === pathname)
      .map(({ path: _path, ...reported }) => reported);

  test.each<[pathname: string, status: number, expectedErrors: object[]]>([
    ["/broken?reported", 500, [{ message: "Broken in the shell", didRequestFail: true }]],
    ["/broken-part", 200, [{ message: "Broken inside Suspense", didRequestFail: false }]],
    ["/broken-client-component", 500, [{ message: "broken in a client component", didRequestFail: true }]],
    ["/broken-client-component-part", 200, [{ message: "broken in a client component", didRequestFail: false }]],
    [
      "/broken-error-page",
      500,
      [
        { message: "Broken, and the error page as well", didRequestFail: true },
        { message: "[trita] The error page failed as well", cause: "The error page is broken", didRequestFail: true },
      ],
    ],
    ["/upstream-error", 500, [{ message: "The CMS failed", didRequestFail: true }]],
    ["/broken-not-found-page", 500, [{ message: "The 404 page is broken", didRequestFail: true }]],
    ["/not-found-in-not-found-page", 500, [{ message: "[trita] The 404 page called notFound()", didRequestFail: true }]],
    ...(adapter === "hono" ? [["/http-exception", 503, [{ message: "Down", didRequestFail: true }]] satisfies [string, number, object[]]] : []),
    ["/missing", 404, []],
    ["/redirect", 303, []],
  ])("setErrorReporter(): %s gives a %i and reports each error once", async (pathname, status, expectedErrors) => {
    const path = pathname.split("?")[0]!;
    const numberBefore = reportedErrors(path).length;
    const response = await get(pathname);
    expect(response.status).toBe(status);
    await response.text();
    await vi.waitFor(() => expect(reportedErrors(path).slice(numberBefore)).toEqual(expectedErrors));
  });

  test.each(["/collection", "/streamed/collection"].flatMap((pathname) => ["shell", "part", "late-part"].map((where) => `${pathname}?where=${where}`)))(
    "%s: a client component that builds itself from its children gets all of them",
    async (pathname) => {
      // The first request can be slow enough to hide a race.
      for (let request = 0; request < 3; request += 1) {
        expect((await (await get(pathname)).text()).match(/<li>/g)).toHaveLength(60);
      }
    },
  );

  test("the visitor leaves during the render: the rest of the page is not rendered", async () => {
    const leave = new AbortController();
    const response = await fetch(url + "/streamed/slow-logging", { signal: leave.signal });
    expect(response.status).toBe(200);
    leave.abort(); // the shell arrived, the slow part (300 ms) not yet
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(log()).not.toContain("fixture: the slow part rendered");
    // Not an error of the app.
    expect(reportedErrors("/streamed/slow-logging")).toEqual([]);
    expect(log()).not.toContain("[trita] Error");
  });

  test("the visitor leaves before the response: not an error of the app", async () => {
    await expect(fetch(url + "/slow-shell", { signal: AbortSignal.timeout(100) })).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(reportedErrors("/slow-shell")).toEqual([]);
  });

  test("redirect() in a server component: 303 with the cookie of the redirect", async () => {
    const response = await get("/redirect");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/");
    expect(response.headers.getSetCookie()).toEqual(["from-redirect=yes; Path=/"]);
  });

  test("a server component as the response: RSC payload with the build id", async () => {
    const response = await get("/part");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/x-component; charset=utf-8");
    expect(response.headers.get("x-trita-build")).toBe(BUILD_ID);
    expect(await response.text()).toContain("fetched");
  });

  test("the production server: a hashed asset may stay in the cache for a year", async () => {
    const html = await (await get("/")).text();
    const assetPath = /(\/assets\/[^"]+\.js)"/.exec(html)![1]!;
    const response = await get(assetPath);
    expect(response.status).toBe(200);
    // Each base writes the header in its own way (srvx without "public"); a year and immutable is what counts.
    expect(response.headers.get("cache-control")).toMatch(/max-age=31536000/);
    expect(response.headers.get("cache-control")).toMatch(/immutable/);
  });

  test("the production server: an unknown asset goes to the app, with its 404 page", async () => {
    const response = await get("/assets/does-not-exist.js");
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("<h1>Not found</h1>");
  });

  test("setCacheHeaders removes the Cache-Control of the handler, and Trita.js puts nothing in its place", async () => {
    const response = await get("/without-cache-control");
    expect(response.status).toBe(200);
    expect(response.headers.has("cache-control")).toBe(false);
  });

  test("httpCacheHeaders: s-maxage from the data and the tags in the header, not streamed", async () => {
    const response = await get("/cached");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toMatch(/^public, max-age=0, s-maxage=(59|60)$/);
    expect(response.headers.get("xkey")).toBe("article:first");
    expect(await response.text()).toContain("Article first");
  });

  test.each(["/", "/cached", "/part", "/missing"])("HEAD %s: the status and headers of GET, without a body", async (pathname) => {
    const getResponse = await get(pathname);
    await getResponse.body?.cancel();
    const headResponse = await fetch(url + pathname, { method: "HEAD", redirect: "manual" });
    expect(headResponse.status).toBe(getResponse.status);
    expect(headResponse.headers.get("content-type")).toBe(getResponse.headers.get("content-type"));
    expect(headResponse.headers.get("cache-control")).toBe(getResponse.headers.get("cache-control"));
    expect(await headResponse.text()).toBe("");
  });

  test.skipIf(adapter === "fetch")("renderHtmlResponse() with c.req.raw: only the given status, and nothing that was set on c", async () => {
    const response = await get("/headers-then-from-request?status=503");
    expect(response.status).toBe(503);
    expect(response.headers.has("cache-control")).toBe(false);
    expect(await response.text()).toContain("</html>");
    expect((await get("/headers-then-from-request")).status).toBe(200);
  });

  test.skipIf(adapter === "fetch")("a cookie from the base before redirect(): stays, next to the one from the redirect", async () => {
    const response = await get("/cookie-then-redirect");
    expect(response.status).toBe(303);
    expect(response.headers.getSetCookie().sort()).toEqual(["from-redirect=yes; Path=/", "from-the-base=yes; Path=/"]);
  });

  test.skipIf(adapter === "fetch")("a Cache-Control from the base before redirect(): not on the redirect", async () => {
    const response = await get("/headers-then-redirect");
    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control") ?? "").not.toContain("s-maxage");
  });

  test.skipIf(adapter === "fetch").each([
    ["/cors/redirect", 303],
    ["/cors/missing", 404],
    ["/cors/broken", 500],
    ["/cors/no-such-route", 404],
  ])("%s, after a middleware that made c.res: %i with the CORS headers, without the Cache-Control of the page", async (pathname, status) => {
    const response = await get(pathname, { origin: "https://other.example.com" });
    await response.text();
    expect(response.status).toBe(status);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://other.example.com");
    expect(response.headers.has("cache-control")).toBe(false);
    expect(response.headers.get("vary")).toContain("Origin");
    if (pathname === "/cors/redirect") {
      expect(response.headers.getSetCookie().sort()).toEqual(["from-redirect=yes; Path=/", "from-the-base=yes; Path=/"]);
    }
    if (pathname === "/cors/missing") expect(response.headers.get("vary")).toContain("Cookie");
  });

  describe("Content Security Policy", () => {
    /** Every <script> tag of the HTML: its attributes and its text. */
    const scriptsIn = (html: string) =>
      [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(([, attributes, text]) => ({ attributes: attributes!, text: text! }));
    /** The scripts that run: without the JSON blocks (the settings), which a policy does not concern. */
    const runningScriptsIn = (html: string) => scriptsIn(html).filter((script) => !script.attributes.includes('type="application/json"'));

    /** Every inline script that runs must be allowed by its hash in the policy: of the text as the browser reads it (\r\n is \n). */
    const expectEveryInlineScriptAllowedByHash = (html: string, policy: string) => {
      for (const script of runningScriptsIn(html).filter(({ attributes }) => !/\bsrc=/.test(attributes))) {
        expect(policy).toContain(`'sha256-${createHash("sha256").update(script.text.replace(/\r\n?/g, "\n")).digest("base64")}'`);
      }
    };

    /** The directives of a policy, by name. */
    const directivesOf = (policy: string) =>
      new Map(policy.split("; ").map((directive) => [directive.split(" ")[0]!, directive.split(" ").slice(1)] as const));

    test("content from a CMS, added while rendering: scripts, CSS and an embed, also from a part inside <Suspense>", async () => {
      const [first, second] = await Promise.all([get("/content-from-the-cms"), get("/content-from-the-cms")]);
      const policy = first.headers.get("content-security-policy")!;
      const directives = directivesOf(policy);
      // The URLs without their query: CSP compares the path.
      expect(directives.get("script-src")).toContain("https://scripts.example.com/widget.js");
      expect(directives.get("frame-src")).toEqual(["https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ"]); // 'none' made way
      expect(policy).not.toContain("not-added");
      // No hash of the CSS next to 'unsafe-inline': it would switch that off for the style props of React.
      expect(directives.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
      expect(directives.has("style-src-attr")).toBe(false);
      const html = await first.text();
      expect(html).toContain("window.fromTheCmsInTheBody = true;");
      expect(html).toContain("window.fromTheCms = 1;\r\n"); // the line ending as the CMS gave it
      expectEveryInlineScriptAllowedByHash(html, policy);
      expect(runningScriptsIn(html).filter(({ attributes }) => !/\bsrc=/.test(attributes))).toHaveLength(2); // the two from the CMS
      // Sorted: the same header and body for every render.
      expect(second.headers.get("content-security-policy")).toBe(policy);
      expect(await second.text()).toBe(html);
    });

    test("a fetched part that adds to the CSP: still the payload, and a warning in production", async () => {
      const response = await get("/script-from-the-cms-part");
      expect(response.status).toBe(200);
      expect(response.headers.has("content-security-policy")).toBe(false);
      await vi.waitFor(() => expect(log()).toContain("addCspHashOfText() or addCspSrc() in a server component that is fetched"));
    });

    test("a page without a Cache-Control of its own: rendered completely, by hash, and Trita.js fills in no Cache-Control", async () => {
      const response = await get("/");
      expect(response.headers.has("cache-control")).toBe(false);
      const policy = response.headers.get("content-security-policy")!;
      expect(policy).toMatch(/^script-src 'self'/);
      expect(policy).not.toContain("nonce");
      const html = await response.text();
      expect(html).toContain("The slow part"); // the <Suspense> part, filled in in the HTML
      expect(html).not.toContain("<!--$?-->");
      expect(html).not.toContain(" nonce=");
      expectEveryInlineScriptAllowedByHash(html, policy);
    });

    test("a page for a shared cache: the only script that runs inline is React's, by its hash", async () => {
      const response = await get("/cached");
      expect(response.headers.get("cache-control")).toContain("s-maxage");
      const policy = response.headers.get("content-security-policy")!;
      expect(policy).not.toContain("nonce");
      const html = await response.text();
      expect(html).toContain("Article first");
      const inlineScripts = scriptsIn(html).filter(({ attributes }) => !/\bsrc=/.test(attributes));
      const dataBlocks = inlineScripts.filter(({ attributes }) => attributes.includes('type="application/json"'));
      const scriptsThatRun = inlineScripts.filter((script) => !dataBlocks.includes(script));
      expect(dataBlocks.length).toBeGreaterThan(1); // the settings and the payload
      expect(scriptsThatRun.map(({ text }) => text.slice(0, 30))).toEqual(['addEventListener("submit",func']);
      expectEveryInlineScriptAllowedByHash(html, policy);
    });

    test("a <Suspense> part that is ready and large: in place in the HTML, without a script of React", async () => {
      const html = await (await get("/large-part")).text();
      expect(html).toContain("END-OF-LARGE-PART</p><!--/$-->");
      expect(html).not.toContain("<!--$?-->");
      expect(runningScriptsIn(html).filter(({ attributes }) => !/\bsrc=/.test(attributes))).toEqual([]);
    });

    test.each([
      ["/private", "private"],
      ["/personal-shell", "private, no-store"],
      ["/personal-shell-browser-may-keep", "private, no-cache"],
    ])("a personal page %s: rendered completely anyway, by hash", async (pathname, cacheControl) => {
      const response = await get(pathname);
      expect(response.headers.get("cache-control")).toBe(cacheControl);
      const policy = response.headers.get("content-security-policy")!;
      expect(policy).not.toContain("nonce");
      const html = await response.text();
      expect(html).toContain("The slow part");
      expect(html).not.toContain("<!--$?-->");
      expectEveryInlineScriptAllowedByHash(html, policy);
    });

    test("under httpCacheHeaders(), a part inside <Suspense> that makes the page personal: private, no-store from the whole report", async () => {
      const response = await get("/personal-part");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).toContain("The slow personal part");
    });

    test.each(["/", "/cached"])("a page with a policy is the same for every render: %s", async (pathname) => {
      const [first, second] = await Promise.all([get(pathname), get(pathname)]);
      expect(await first.text()).toBe(await second.text());
    });

    test.each(["/streamed/private", "/streamed/personal-shell", "/streamed/personal-shell-browser-may-keep"])(
      "without a policy, a personal page %s streams: not buffered",
      async (pathname) => {
        const response = await get(pathname);
        expect(response.headers.has("content-security-policy")).toBe(false);
        if (pathname === "/streamed/personal-shell") expect(response.headers.get("cache-control")).toBe("private, no-store");
        if (pathname === "/streamed/personal-shell-browser-may-keep") expect(response.headers.get("cache-control")).toBe("private, no-cache");
        const html = await response.text();
        // The fallback went out first: the <Suspense> part came later, in one of React's scripts.
        expect(html).toContain("<!--$?-->");
        expect(html).toContain("The slow part");
        expect(runningScriptsIn(html).some(({ text }) => text.includes("$RC("))).toBe(true);
      },
    );

    test("an error page also gets the policy", async () => {
      expect((await get("/missing")).headers.get("content-security-policy")).toContain("script-src");
      expect((await get("/broken")).headers.get("content-security-policy")).toContain("script-src");
    });

    test("a policy that the handler set: its directives stay, with the missing ones and the hashes of the page", async () => {
      const response = await get("/own-policy");
      const policy = response.headers.get("content-security-policy")!;
      expect(directivesOf(policy).get("default-src")).toEqual(["'self'"]);
      expect(directivesOf(policy).has("script-src")).toBe(true); // from csp()
      expectEveryInlineScriptAllowedByHash(await response.text(), policy);
    });

    test("only on HTML: not on JSON", async () => {
      const response = await get("/server-function-ids");
      expect(response.status).toBe(200);
      expect(response.headers.has("content-security-policy")).toBe(false);
    });
  });

  test("QUERY: a page rendered from the body of the request", async () => {
    const response = await fetch(url + "/preview", {
      method: "QUERY",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "A new title" }),
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("A new title");
    expect(await (await get("/preview")).text()).toContain("The saved title");
  });

  describe("request headers and cookies: Vary from what the app read", () => {
    const varyNamesOf = (response: Response) => (response.headers.get("vary") ?? "").split(",").map((name) => name.trim().toLowerCase());

    test("getRequestHeader() in a page: setCacheHeaders adds to Vary (Origin and the reported names)", async () => {
      const response = await get("/language", { "accept-language": "nl" });
      expect(response.headers.get("cache-control")).toBe("public, max-age=60");
      expect(varyNamesOf(response).slice(0, 2)).toEqual(["origin", "accept-language"]);
      expect(await response.text()).toMatch(/Language (<!-- -->)?nl/);
    });

    test("getRequestHeader() in a fetched server component: setCacheHeaders adds to the Vary of the payload", async () => {
      const response = await get("/language-part", { "accept-language": "de" });
      expect(varyNamesOf(response)).toEqual(["origin", "accept-language"]);
      expect(await response.text()).toContain("language de");
    });

    test("getRequestCookie() under httpCacheHeaders(): Vary: Cookie, and the s-maxage of any cacheable page", async () => {
      const response = await get("/theme", { cookie: "theme=dark" });
      expect(varyNamesOf(response)).toContain("cookie");
      expect(response.headers.get("cache-control")).toMatch(/^public, max-age=0, s-maxage=\d+$/); // the remaining lifetime of the article
      expect(await response.text()).toMatch(/Theme (<!-- -->)?dark/);
    });

  });

  describe("server functions", () => {
    test("a call: the return value, never cacheable", async () => {
      const response = await callServerFunction(ids.add, "[2,3]");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/x-component; charset=utf-8");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("x-trita-build")).toBe(BUILD_ID);
      expect(await response.text()).toMatch(/^0:5$/m);
    });

    test("redirect(): 204 with x-trita-redirect and the cookie of the redirect", async () => {
      const response = await callServerFunction(ids.goToThanks, "[]");
      expect(response.status).toBe(204);
      expect(response.headers.get("x-trita-redirect")).toBe("/thanks");
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.getSetCookie()).toEqual(["thanks=yes; Path=/"]);
    });

    test("notFound(): 404", async () => {
      expect((await callServerFunction(ids.findNothing, "[]")).status).toBe(404);
    });

    test("from another build: 409", async () => {
      expect((await callServerFunction(ids.add, "[1,1]", { "x-trita-build": "old" })).status).toBe(409);
    });

    test("only POST", async () => {
      const response = await fetch(url + "/_functions");
      expect(response.status).toBe(405);
    });

    test.each<[name: string, body: string, headers: Record<string, string>]>([
      ["a body that is not JSON", "broken", {}],
      ["arguments that are not a list", "5", {}],
      ["form data that cannot be parsed", "broken", { "content-type": "multipart/form-data; boundary=x" }],
    ])("%s: 400, not an error of the app", async (_name, body, headers) => {
      const response = await callServerFunction(ids.add, body, headers);
      expect(response.status).toBe(400);
      expect(await response.text()).toBe("The arguments cannot be read");
    });
  });

  describe("a form with a server function, without JavaScript", () => {
    const submitName = async (name: string, origin = url) => {
      const html = await (await get("/sign-up")).text();
      const form = /<form[\s\S]*?<\/form>/.exec(html)![0];
      const formData = new FormData();
      for (const [, fieldName, value] of form.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?\/>/g)) {
        formData.append(fieldName!.replaceAll("&quot;", '"'), (value ?? "").replaceAll("&quot;", '"'));
      }
      formData.append("name", name);
      return fetch(url + "/sign-up", { method: "POST", redirect: "manual", body: formData, headers: { origin } });
    };

    test("success: the page with the result; a Cache-Control of the handler stays (the app decided)", async () => {
      const response = await submitName("Sanne");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, s-maxage=60");
      expect(await response.text()).toContain("Welcome Sanne");
    });

    test("an error: the app picks the status (422)", async () => {
      const response = await submitName("");
      expect(response.status).toBe(422);
      expect(await response.text()).toContain("Error: <!-- -->empty");
    });

    test("redirect(): 303 with the cookie of the redirect", async () => {
      const response = await submitName("to-thanks");
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/thanks");
      expect(response.headers.getSetCookie()).toEqual(["thanks=yes; Path=/"]);
    });

    test("from another site: 403", async () => {
      expect((await submitName("Sanne", "https://malicious.example")).status).toBe(403);
    });

    test("a server function this build does not know (an old page): 404, not an error in the log", async () => {
      const formData = new FormData();
      formData.append("$ACTION_ID_this-build-does-not-know-it", "");
      formData.append("name", "Sanne");
      const response = await fetch(url + "/sign-up", { method: "POST", redirect: "manual", body: formData, headers: { origin: url } });
      expect(response.status).toBe(404);
      expect(log()).not.toContain("this-build-does-not-know-it");
    });

    test("React fields that cannot be read: 400, not an error of the app", async () => {
      const formData = new FormData();
      formData.append("$ACTION_REF_1", "");
      formData.append("$ACTION_1:0", "not JSON");
      const response = await fetch(url + "/sign-up", { method: "POST", redirect: "manual", body: formData, headers: { origin: url } });
      expect(response.status).toBe(400);
    });

    test("React fields that do not make a server function: 400", async () => {
      const formData = new FormData();
      formData.append("$ACTION_1", "made up");
      const response = await fetch(url + "/sign-up", { method: "POST", redirect: "manual", body: formData, headers: { origin: url } });
      expect(response.status).toBe(400);
    });
  });

  describe("setResponseCookie()", () => {
    const cookies = (theme: string) => [`theme=${theme}; Path=/; Max-Age=60`, "chosen=yes; Path=/"];

    const submitTheme = async (theme: string) => {
      const html = await (await get("/choose-theme")).text();
      const formData = new FormData();
      formData.append(/name="(\$ACTION_ID_[^"]+)"/.exec(html)![1]!, "");
      formData.append("theme", theme);
      return fetch(url + "/choose-theme", { method: "POST", redirect: "manual", body: formData, headers: { origin: url, cookie: "theme=light" } });
    };

    /** The same function, the way the browser calls it and as a form without JavaScript. */
    const ways = [
      ["a call", (theme: string) => callServerFunction(ids.chooseTheme, JSON.stringify([theme]), { cookie: "theme=light" })],
      ["a form", submitTheme],
    ] as const;

    describe.each(ways)("%s", (way, choose) => {
      test("the cookies are on the response", async () => {
        const response = await choose("dark");
        expect(response.status).toBe(200);
        expect(response.headers.getSetCookie()).toEqual(cookies("dark"));
        // In a form without JavaScript the page is the same request: it must not show what was remembered before the change.
        expect(await response.text()).toContain(way === "a form" ? "Current theme: dark" : '0:"light"');
      });

      test("with redirect(): next to its own cookie", async () => {
        const response = await choose("redirect");
        expect(response.status).toBe(way === "a form" ? 303 : 204);
        expect(response.headers.getSetCookie().sort()).toEqual([...cookies("redirect"), "from-redirect=yes"].sort());
      });

      test("with a response of its own", async () => {
        const response = await choose("gone");
        expect(response.status).toBe(410);
        expect(response.headers.getSetCookie()).toEqual(cookies("gone"));
      });

      test.each([["missing", 404], ["broken", 500]] as const)("after that %s: %i without cookies", async (theme, status) => {
        const response = await choose(theme);
        expect(response.status).toBe(status);
        expect(response.headers.getSetCookie()).toEqual([]);
      });
    });

    test("the function succeeded and the page after it redirects: the cookies are there too", async () => {
      const response = await submitTheme("redirects-the-page");
      expect(response.status).toBe(303);
      expect(response.headers.getSetCookie()).toEqual(cookies("redirects-the-page"));
    });

    test("the function succeeded and the page after it fails: the error page with the cookies", async () => {
      const response = await submitTheme("breaks-the-page");
      expect(response.status).toBe(500);
      expect(response.headers.getSetCookie()).toEqual(cookies("breaks-the-page"));
    });
  });

  // The last test: it stops the server. The production server is the app's own (app/production-server.ts):
  // @hono/node-server for Hono, srvx for fetch.
  test("SIGTERM: the server of the app stops cleanly", async () => {
    const exited = new Promise<number | null>((resolve) => child!.on("exit", resolve));
    child!.kill("SIGTERM");
    expect(await exited).toBe(0);
  });
});
