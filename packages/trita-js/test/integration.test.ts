import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { trita } from "../src/vite.ts";

/**
 * The whole contract with React and @vitejs/plugin-rsc: a production build of test/fixture, started
 * as a real Node server (dist/rsc/server.js), and then HTTP. Run this after every upgrade of react,
 * react-dom, react-server-dom-webpack or @vitejs/plugin-rsc.
 *
 * This test exists for errors that dev does not show: a build that breaks on a "use client" file
 * without a default export, and a 500 on the first request with a client component after a start.
 */
const root = fileURLToPath(new URL("./fixture", import.meta.url));
const BUILD_ID = "integration";
/** The key for inline server functions: the fixture passes it from this environment variable to serverFunctions(). */
const ENCRYPTION_KEY_VARIABLE = "TRITA_TEST_ENCRYPTION_KEY";
const ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

beforeAll(async () => {
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
  // Like `vite build`: NODE_ENV production. Vitest sets "test", and then JSX becomes development JSX
  // (jsxDEV), which the production runtime of React does not have.
  const env = { NODE_ENV: process.env.NODE_ENV, TRITA_BUILD_ID: process.env.TRITA_BUILD_ID };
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
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}, 120_000);

const servers = new Set<ChildProcess>();

interface Server {
  url: string;
  /** Everything the server has logged so far. */
  log: () => string;
  stop: () => void;
}

/**
 * Starts dist/rsc/server.js on a free port and returns the base URL as soon as it listens. With the key
 * for inline server functions; extraEnvironment can replace it (undefined: leave it out).
 */
async function start(extraEnvironment: Record<string, string | undefined> = {}): Promise<Server> {
  const environment: Record<string, string | undefined> = {
    ...process.env,
    PORT: "0",
    NODE_ENV: "production",
    [ENCRYPTION_KEY_VARIABLE]: ENCRYPTION_KEY,
    ...extraEnvironment,
  };
  for (const [name, value] of Object.entries(environment)) if (value === undefined) delete environment[name];
  const child = spawn(process.execPath, [path.join(root, "dist/rsc/server.js")], {
    cwd: root, // the app serves its assets from ./dist/client, relative to where it starts
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
  });
  servers.add(child);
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
  const stop = () => {
    child.kill("SIGTERM");
    servers.delete(child);
  };
  // The log and the response come over their own pipe: a test that expects a message has to wait for it.
  return { url, log: () => output, stop };
}

afterAll(() => {
  for (const child of servers) child.kill("SIGTERM");
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
});

describe("cold start", () => {
  // Each its own, fresh server: the first request is what is being tested.
  test.each(["/client-component", "/part?n=2", "/"])("the first request after a start (%s) succeeds", async (first) => {
    const server = await start();
    try {
      const res = await fetch(server.url + first);
      expect(res.status, server.log()).toBe(200);
      expect(server.log()).not.toContain("[trita]");
    } finally {
      server.stop();
    }
  });
});

/** The RSC payload of a page: all pieces from `(self.__tritaPagePayload||=[]).push("…")`, joined. */
function readPagePayload(html: string): string {
  return [...html.matchAll(/\(self\.__tritaPagePayload\|\|=\[\]\)\.push\(("(?:[^"\\]|\\.)*")\)/g)]
    .map((match) => JSON.parse(match[1]) as string)
    .join("");
}

/** The settings the server put in the page for the browser (a JSON block, #trita-page-settings). */
function readPageSettings(html: string): Record<string, unknown> {
  return JSON.parse(/<script type="application\/json" id="trita-page-settings">(\{.*?\})<\/script>/.exec(html)![1]) as Record<string, unknown>;
}

describe("pages: one React tree", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  test("a page with a client component: HTML, the payload and the settings in the page, and the client entry", async () => {
    const html = await (await fetch(server.url + "/client-component")).text();
    expect(html).toContain("Counter <!-- -->3");
    // The payload contains the tree, with a reference to the client component (a row `<n>:I[…]`).
    const payload = readPagePayload(html);
    expect(payload).toContain("With a client component");
    expect(payload).toMatch(/^\d+:I\[/m);
    expect(readPageSettings(html)).toEqual({ url: server.url + "/client-component", serverFunctionsPath: "/_functions" });
    const src = /<script[^>]*type="module"[^>]*src="([^"]+)"|<script[^>]*src="([^"]+)"[^>]*type="module"/.exec(html);
    const clientEntry = src?.[1] ?? src?.[2];
    expect(clientEntry).toMatch(/^\/assets\/.+\.js$/);
    expect((await fetch(server.url + clientEntry)).status).toBe(200);
  });

  test("the payload scripts stand inside <body>: the document ends with </body></html> after the last one", async () => {
    const html = await (await fetch(server.url + "/client-component")).text();
    expect(html.endsWith("</script></body></html>")).toBe(true);
    expect(html.match(/<\/body>/g)).toHaveLength(1);
    expect(html.indexOf("__tritaPagePayload")).toBeGreaterThan(html.indexOf("<body>"));
  });

  test("a page without client components hydrates as well: the payload and the client entry are there", async () => {
    const html = await (await fetch(server.url + "/")).text();
    expect(html).toContain("<h1>Only HTML</h1>");
    expect(readPagePayload(html)).toContain("Only HTML");
    expect(html).toContain('type="module"');
  });

  test("an unknown route: 404 with the error page", async () => {
    const res = await fetch(server.url + "/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("<h1>Not found</h1>");
  });
});

describe("useId", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  test("two client components with useId: each label points at its own field", async () => {
    const html = await (await fetch(server.url + "/use-id")).text();
    const fields = [...html.matchAll(/<label for="([^"]+)">([^<]+)<\/label><input id="([^"]+)"/g)].map(([, forOfLabel, label, idOfInput]) => ({
      forOfLabel,
      label,
      idOfInput,
    }));
    expect(fields.map((field) => field.label)).toEqual(["First name", "Last name"]);
    for (const field of fields) expect(field.forOfLabel).toBe(field.idOfInput);
    expect(new Set(fields.map((field) => field.idOfInput)).size).toBe(2);
  });

  test("server components: the page and every fetched part each give different ids", async () => {
    const html = await (await fetch(server.url + "/use-id-servercomponent")).text();
    const idsInHtml = [...html.matchAll(/<span id="([^"]+)">(in the page|as children of a client component)<\/span>/g)].map(
      (match) => match[1],
    );
    expect(idsInHtml).toHaveLength(2);
    // Fetching the same part twice, like a client component that does it twice: those must be different ids as well.
    const idsInParts = await Promise.all(
      [1, 2].map(async () => {
        const payload = await (await fetch(server.url + "/part-with-id")).text();
        return /"id":"([^"]+)"/.exec(payload)![1];
      }),
    );
    const allIds = [...idsInHtml, ...idsInParts];
    expect(new Set(allIds).size, allIds.join(", ")).toBe(4);
  });
});

describe("streaming and errors", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  /** The body as chunks, with when each chunk arrived (ms after the start). */
  async function readWithTimes(path: string) {
    const startedAt = performance.now();
    const res = await fetch(server.url + path);
    const decoder = new TextDecoder();
    const parts: { text: string; at: number }[] = [];
    for await (const chunk of res.body!) parts.push({ text: decoder.decode(chunk, { stream: true }), at: performance.now() - startedAt });
    return { status: res.status, parts, html: parts.map((part) => part.text).join("") };
  }

  test("a slow <Suspense> in a client component does not hold up the page; the part and its payload come later", async () => {
    const { status, parts, html } = await readWithTimes("/streams");
    expect(status).toBe(200);
    const arrivalOf = (text: string) => parts.find((_, index) => parts.slice(0, index + 1).map((part) => part.text).join("").includes(text))!.at;
    // The shell of the page (with the fallback) is there well before the text is.
    expect(arrivalOf("After the client component")).toBeLessThan(arrivalOf("Finally done") - 150);
    expect(html).toContain("One moment");
    expect(html).toContain('$RC("B:0","S:0")');
    // The part in the payload comes in the same later piece of the stream, before the end of the document.
    expect(readPagePayload(html)).toContain("Finally done");
    expect(html.endsWith("</body></html>")).toBe(true);
  });

  test("notFound() in a server component as children of a client component, in the shell: 404", async () => {
    const res = await fetch(server.url + "/not-found-in-children");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("<h1>Not found</h1>");
  });

  test("an error in a client component in the shell: 500 with the error page", async () => {
    const res = await fetch(server.url + "/fails-in-shell");
    expect(res.status).toBe(500);
    expect(await res.text()).toContain("<h1>Error</h1>");
    // Once: React reports it, and errorHandler() gets it as well.
    await vi.waitFor(() => expect(server.log().match(/Error: broken in a client component/g)).toHaveLength(1));
  });

  test("getRequestCookie() on a page per visitor: the value, no warning", async () => {
    const res = await fetch(server.url + "/theme-per-visitor", { headers: { cookie: "theme=dark; _ga=1" } });
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/Theme (<!-- -->)?dark/);
    expect(server.log()).not.toMatch(/\[trita\].*getRequestCookie/);
  });

  test("getRequestCookie() under a public Cache-Control: the headers of the handler, and Vary: Cookie", async () => {
    const res = await fetch(server.url + "/theme-shared", { headers: { cookie: "theme=dark; _ga=1" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.headers.get("cdn-cache-control")).toBe("max-age=600");
    // Filled in where the handler set no Vary: every variant of the cookie is its own page in a shared cache.
    expect(res.headers.get("vary")).toBe("Cookie");
    expect(await res.text()).toMatch(/Theme (<!-- -->)?dark/);
  });

  test("notFound() inside <Suspense>: 200, with noindex and the meaning in the digest for the browser", async () => {
    const res = await fetch(server.url + "/not-found-in-suspense");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Waiting for the product");
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(readPagePayload(html)).toMatch(/"digest":"trita-\d+;not-found"/);
    // The meta comes after the shell, inside <body>.
    expect(html.indexOf("noindex")).toBeGreaterThan(html.indexOf("<body"));
    await vi.waitFor(() => expect(server.log()).toMatch(/notFound\(\) inside <Suspense>/));
  });

  test("redirect() inside <Suspense>: 200, with a refresh to the URL and the URL in the digest", async () => {
    const res = await fetch(server.url + "/redirect-in-suspense", { redirect: "manual" });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<meta http-equiv="refresh" content="0;url=/thanks?from=stream;part">');
    // Everything after the kind is the URL, also a ";" in it.
    expect(readPagePayload(html)).toMatch(/"digest":"trita-\d+;redirect;\/thanks\?from=stream;part"/);
    expect(html).not.toContain("noindex");
  });

  test("redirect() inside <Suspense> to a javascript: URL: no refresh, and a message in the log", async () => {
    const res = await fetch(server.url + "/redirect-in-suspense?to=" + encodeURIComponent("javascript:alert(1)"));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Waiting for the account");
    expect(html).not.toContain('http-equiv="refresh"');
    await vi.waitFor(() => expect(server.log()).toContain("[trita] redirect() in a streamed part to a URL that is not http(s), ignored: javascript:alert(1)"));
  });

  test("notFound() and redirect() in the shell keep their real status", async () => {
    expect((await fetch(server.url + "/not-found-in-children")).status).toBe(404);
  });

  test("an error in a <Suspense>: the page comes, the browser renders that part again", async () => {
    const res = await fetch(server.url + "/fails-in-suspense");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("This part works");
    // The marker from React for the browser: render this boundary yourself.
    expect(html).toContain("<!--$!-->");
    await vi.waitFor(() => expect(server.log()).toContain("broken in a client component"));
  });
});

describe("renderServerComponentResponse", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  test("returns an RSC payload with the build id", async () => {
    const res = await fetch(server.url + "/part?n=5");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/x-component; charset=utf-8");
    expect(res.headers.get("x-trita-build")).toBe(BUILD_ID);
    const body = await res.text();
    expect(body).toContain("Part ");
    // Client components go along as a reference, not as HTML.
    expect(body).toMatch(/"Badge"/);
  });

  test("notFound() in the component: 404", async () => {
    expect((await fetch(server.url + "/part-missing")).status).toBe(404);
  });

  test("every Set-Cookie of the handler stays, also when Trita.js adds Vary", async () => {
    const res = await fetch(server.url + "/part-with-cookies");
    expect(res.headers.getSetCookie()).toEqual(["first=1", "second=2"]);
    expect(res.headers.get("vary")).toBe("Accept-Language");
  });
});

describe("cache headers of a page and a server component", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  test("setCacheHeaders gets the whole report: the page renders completely, also without a Content Security Policy", async () => {
    const res = await fetch(server.url + "/cache-headers-see-everything");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain("Per visitor");
    // No pending boundary: React sent the part in place, not a fallback swapped later (the fallback is still in
    // the payload of the page, as a prop of <Suspense>).
    expect(html).not.toContain("<!--$?-->");
  });

  test("a shell that makes the page personal: it streams, and cacheControlFromReport() of the report of the shell is private, no-store", async () => {
    const res = await fetch(server.url + "/cache-headers-personal-shell");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain("<!--$?-->");
    expect(html).toContain("Per visitor");
  });

  test.each([
    ["/reads-language", "Accept-Language"],
    ["/part-reads-language", "Accept-Language"],
    ["/reads-language-with-own-vary", "Origin, Accept-Language"],
    ["/reads-language-without-vary", null],
  ])("Vary of %s: %s", async (path, vary) => {
    const res = await fetch(server.url + path, { headers: { "accept-language": "nl" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("vary")).toBe(vary);
    expect(await res.text()).toMatch(/Language.{0,20}nl/);
  });
});

describe("forms", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  const post = (body: string, headers: Record<string, string> = {}) =>
    fetch(server.url + "/form", {
      method: "POST",
      redirect: "manual",
      body,
      headers: { "content-type": "application/x-www-form-urlencoded", origin: server.url, ...headers },
    });

  test("success: 303", async () => {
    const res = await post("name=Sanne");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/thanks");
  });

  test("error without JavaScript: 422 with the page", async () => {
    const res = await post("name=");
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("Error: <!-- -->empty");
  });

  test("another site: 403 (csrf() from Hono)", async () => {
    const res = await post("name=Sanne", { origin: "https://malicious.example" });
    expect(res.status).toBe(403);
  });
});

describe("thrown responses keep the headers of c, like with Hono", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  const get = (path: string) => fetch(server.url + path, { redirect: "manual" });

  test("redirect() in a handler: the cookie from setCookie() and the one from the redirect", async () => {
    const res = await get("/redirect-with-cookie");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/thanks");
    expect(res.headers.getSetCookie()).toEqual(["session=from-handler; Path=/", "own=from-redirect; Path=/"]);
  });

  test("redirect() in a server component: also after renderHtmlResponse() read c.res", async () => {
    const res = await get("/redirect-in-page");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/thanks");
    expect(res.headers.getSetCookie()).toEqual(["session=from-handler; Path=/", "own=from-redirect; Path=/"]);
  });

  test("an HTTPException: its own response, with the cookie", async () => {
    const res = await get("/http-exception-with-cookie");
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("Login required");
    expect(res.headers.getSetCookie()).toEqual(["session=from-handler; Path=/"]);
  });
});

/**
 * The id and the encrypted value of the inline server function on /functions-inline, from the payload
 * of the page. The internal contract with @vitejs/plugin-rsc: { id, bound }, with bound a row with the
 * encrypted value as a JSON string.
 */
async function readInlineServerFunction(serverUrl: string) {
  const html = await (await fetch(serverUrl + "/functions-inline")).text();
  const payload = readPagePayload(html);
  const reference = /"id":"([^"]+)","bound":"\$@(\d+)"/.exec(payload);
  const boundRow = new RegExp(`^${reference![2]}:\\["\\$@(\\d+)"\\]$`, "m").exec(payload)?.[1];
  const encrypted = new RegExp(`^${boundRow}:("[^"]+")$`, "m").exec(payload)?.[1];
  expect(encrypted).toBeTruthy();
  return { serverFunctionId: reference![1], encrypted: encrypted!, payload };
}

describe("serverFunctions()", () => {
  let server: Server;
  let ids: Record<string, string>;
  beforeAll(async () => {
    server = await start();
    ids = await (await fetch(server.url + "/function-ids")).json();
  });
  afterAll(() => server?.stop());

  /** The way the browser calls a server function (trita-js/client/call-server-function.ts). */
  const call = (id: string | undefined, body: string, headers: Record<string, string> = {}) =>
    fetch(server.url + "/_functions", {
      method: "POST",
      redirect: "manual",
      body,
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        origin: server.url,
        "x-trita-build": BUILD_ID,
        ...(id ? { "x-trita-server-function": id } : {}),
        ...headers,
      },
    });

  test("the path is in the settings of the page, and the function as a prop goes along as a reference", async () => {
    expect(ids.add).toMatch(/#add$/);
    const html = await (await fetch(server.url + "/functions")).text();
    expect(readPageSettings(html).serverFunctionsPath).toBe("/_functions");
    expect(readPagePayload(html)).toContain(ids.add);
  });

  test("useId() in JSX that a server function returns: different ids on every call, and different from the page", async () => {
    const html = await (await fetch(server.url + "/use-id-servercomponent")).text();
    const idInPage = /<span id="([^"]+)">in the page<\/span>/.exec(html)![1];
    const idsFromCalls = await Promise.all(
      [1, 2].map(async () => {
        const res = await call(ids.makeLabel, "[]");
        expect(res.status).toBe(200);
        return /"id":"([^"]+)"/.exec(await res.text())![1];
      }),
    );
    const allIds = [idInPage, ...idsFromCalls];
    expect(new Set(allIds).size, allIds.join(", ")).toBe(3);
  });

  test("a call: the return value as an RSC payload, never cacheable", async () => {
    const res = await call(ids.add, "[2,3]");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/x-component; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-trita-build")).toBe(BUILD_ID);
    expect(await res.text()).toMatch(/^0:5$/m);
  });

  test("redirect(): 204 with the location in a header, not a real redirect", async () => {
    const res = await call(ids.goToThanks, "[]");
    expect(res.status).toBe(204);
    expect(res.headers.get("x-trita-redirect")).toBe("/thanks");
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.getSetCookie()).toEqual(["thanks=yes; Path=/"]);
  });

  test("notFound(): 404", async () => {
    expect((await call(ids.findNothing, "[]")).status).toBe(404);
  });

  test("an error in the function: 500 through app.onError", async () => {
    const res = await call(ids.fail, "[]");
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("server function fails");
  });

  test("an id this build does not know: 404", async () => {
    expect((await call("does-not-exist#add", "[]")).status).toBe(404);
    expect((await call(ids.add.replace(/#add$/, "#doesNotExist"), "[]")).status).toBe(404);
  });

  test("a file that throws when loaded: 500 with the error in the log, not a 404", async () => {
    // Only a client component imports it, so the id is only in the build.
    const assetsDirectory = path.join(root, "dist/rsc/assets");
    const brokenFile = readdirSync(assetsDirectory).find((name) => name.startsWith("broken-functions"))!;
    const fileHash = /registerServerReference\(explodeOnLoad, "([^"]+)"/.exec(
      readFileSync(path.join(assetsDirectory, brokenFile), "utf8"),
    )?.[1];
    expect(fileHash).toBeTruthy();
    expect((await call(`${fileHash}#explodeOnLoad`, "[]")).status).toBe(500);
    await vi.waitFor(() => expect(server.log()).toContain("broken-functions does not load"));
  });

  // The internal contract with @vitejs/plugin-rsc: an inline server function goes into the payload of the
  // page as { id, bound }, with the captured values encrypted. The browser sends those back as the
  // first arguments on a call. If this fails after an upgrade, look at the format in the payload.
  test("an inline server function: the captured value goes along encrypted and comes back", async () => {
    const { serverFunctionId, encrypted, payload } = await readInlineServerFunction(server.url);
    expect(serverFunctionId).toMatch(/#\$\$hoist_\d+_greet$/);
    expect(payload).not.toContain("Sanne");

    const res = await call(serverFunctionId, `[${encrypted},"hello"]`);
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/^0:"hello Sanne"$/m);

    // With a different value than the one the server encrypted: no response with data.
    const tampered = await call(serverFunctionId, `["${"A".repeat(60)}","hello"]`);
    expect(tampered.status).toBe(500);
  });

  test("from another build: 409 with the build id of the server", async () => {
    const res = await call(ids.add, "[2,3]", { "x-trita-build": "old" });
    expect(res.status).toBe(409);
    expect(res.headers.get("x-trita-build")).toBe(BUILD_ID);
  });

  test("without the header with the id: 400", async () => {
    expect((await call(undefined, "[2,3]")).status).toBe(400);
  });

  test("from another site: 403 by csrf()", async () => {
    expect((await call(ids.add, "[2,3]", { origin: "https://elsewhere.example" })).status).toBe(403);
  });

  test("only POST", async () => {
    const res = await fetch(server.url + "/_functions");
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});

describe("serverFunctions({ encryptionKey })", () => {
  /** The way the browser calls an inline server function, with the encrypted value as the first argument. */
  const callInline = (serverUrl: string, serverFunctionId: string, encrypted: string) =>
    fetch(serverUrl + "/_functions", {
      method: "POST",
      body: `[${encrypted},"hello"]`,
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        origin: serverUrl,
        "x-trita-build": BUILD_ID,
        "x-trita-server-function": serverFunctionId,
      },
    });

  test("the key is not in the build", () => {
    const rscDirectory = path.join(root, "dist/rsc");
    const files = readdirSync(rscDirectory, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".js"));
    for (const file of files) expect(readFileSync(path.join(rscDirectory, file), "utf8")).not.toContain(ENCRYPTION_KEY);
  });

  test("two servers with the same key: one encrypts, the other decrypts", async () => {
    const [renderingServer, callingServer] = await Promise.all([start(), start()]);
    try {
      const { serverFunctionId, encrypted } = await readInlineServerFunction(renderingServer.url);
      const res = await callInline(callingServer.url, serverFunctionId, encrypted);
      expect(res.status).toBe(200);
      expect(await res.text()).toMatch(/^0:"hello Sanne"$/m);
    } finally {
      renderingServer.stop();
      callingServer.stop();
    }
  });

  test("a different key: the value from the first is unusable", async () => {
    const otherKey = Buffer.alloc(32, 9).toString("base64");
    const [renderingServer, callingServer] = await Promise.all([start(), start({ [ENCRYPTION_KEY_VARIABLE]: otherKey })]);
    try {
      const { serverFunctionId, encrypted } = await readInlineServerFunction(renderingServer.url);
      expect((await callInline(callingServer.url, serverFunctionId, encrypted)).status).toBe(500);
    } finally {
      renderingServer.stop();
      callingServer.stop();
    }
  });

  test("encryptionKey undefined: the key from the build, shared by servers of the same build", async () => {
    const withoutKey = { [ENCRYPTION_KEY_VARIABLE]: undefined };
    const [renderingServer, callingServer] = await Promise.all([start(withoutKey), start(withoutKey)]);
    try {
      const { serverFunctionId, encrypted } = await readInlineServerFunction(renderingServer.url);
      const res = await callInline(callingServer.url, serverFunctionId, encrypted);
      expect(res.status).toBe(200);
      expect(await res.text()).toMatch(/^0:"hello Sanne"$/m);
    } finally {
      renderingServer.stop();
      callingServer.stop();
    }
  });

  test.each([
    ["empty", ""],
    ["of the wrong length", Buffer.alloc(16).toString("base64")],
  ])("a key that is %s: the server does not start", async (_, key) => {
    await expect(start({ [ENCRYPTION_KEY_VARIABLE]: key })).rejects.toThrow("32 bytes");
  });
});

/** The characters that React escapes in an attribute, back to text. */
function decodeHtmlAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

describe("runServerFunctionFromForm(): forms with a server function without JavaScript", () => {
  let server: Server;
  beforeAll(async () => {
    server = await start();
  });
  afterAll(() => server?.stop());

  /** The nth form on the page: 0 is signing up (signUp), 1 the newsletter (subscribe). */
  const readForm = (html: string, formIndex: number) => {
    const form = [...html.matchAll(/<form[\s\S]*?<\/form>/g)][formIndex]?.[0];
    if (!form) throw new Error(`form ${formIndex} is not in the HTML`);
    return form;
  };

  /** The hidden fields that React put in the form ($ACTION_REF_…, $ACTION_KEY), from the HTML. */
  const readHiddenFields = (form: string): [string, string][] =>
    [...form.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?\/>/g)].map(([, name, value]) => [
      decodeHtmlAttribute(name!),
      decodeHtmlAttribute(value ?? ""),
    ]);

  /** Submits the form like a browser without JavaScript: the hidden fields plus the input. */
  const submit = (fields: [string, string][], headers: Record<string, string> = {}) => {
    const formData = new FormData();
    for (const [name, value] of fields) formData.append(name, value);
    return fetch(server.url + "/sign-up", {
      method: "POST",
      redirect: "manual",
      body: formData,
      headers: { origin: server.url, ...headers },
    });
  };

  const submitName = async (name: string, options: { html?: string; formIndex?: number } = {}) => {
    const page = options.html ?? (await (await fetch(server.url + "/sign-up")).text());
    return submit([...readHiddenFields(readForm(page, options.formIndex ?? 0)), ["name", name]]);
  };

  test("the HTML: a POST to the page itself, with the fields from React", async () => {
    const html = await (await fetch(server.url + "/sign-up")).text();
    const form = readForm(html, 0);
    const formTag = /<form[^>]*>/.exec(form)?.[0];
    expect(formTag).toMatch(/method="POST"/i);
    expect(formTag).toMatch(/enctype="multipart\/form-data"/i);
    expect(formTag).not.toMatch(/action="[^"]+"/);
    const names = readHiddenFields(form).map(([name]) => name);
    expect(names.some((name) => name.startsWith("$ACTION_REF_"))).toBe(true);
    expect(names).toContain("$ACTION_KEY");
    expect(readPageSettings(html).formState).toBeUndefined();
  });

  test("success: the page with the result, the marker from React, and the formState for the hydration", async () => {
    const res = await submitName("Sanne");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain("Message: <!-- -->Welcome Sanne");
    expect(html).toContain("Submitted: <!-- -->1");
    // React marks the useActionState that belongs to the formState; the browser reads this when hydrating.
    expect(html).toContain("<!--F!-->");
    expect(readPageSettings(html).formState).toEqual(expect.stringContaining("Welcome Sanne"));
  });

  test("submitting once more from that page: the previous state goes along", async () => {
    const first = await (await submitName("Sanne")).text();
    const second = await submitName("Sanne", { html: first });
    expect(await second.text()).toContain("Submitted: <!-- -->2");
  });

  test("an error: the app picks the status (here 422 through getServerFunctionResult)", async () => {
    const res = await submitName("");
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("Error: <!-- -->empty");
  });

  test("redirect(): a real 303, with the cookie of the redirect", async () => {
    const res = await submitName("to-thanks");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/thanks");
    expect(res.headers.getSetCookie()).toEqual(["thanks=yes; Path=/"]);
  });

  test("without the fields from React: 400", async () => {
    expect((await submit([["name", "Sanne"]])).status).toBe(400);
  });

  test("from another site: 403 by csrf()", async () => {
    const page = await (await fetch(server.url + "/sign-up")).text();
    const res = await submit([...readHiddenFields(readForm(page, 0)), ["name", "Sanne"]], {
      origin: "https://elsewhere.example",
    });
    expect(res.status).toBe(403);
  });

  describe("getServerFunctionResult(): two forms on one page", () => {
    test("the first form: only getServerFunctionResult(signUp) gives a result", async () => {
      const res = await submitName("Sanne", { formIndex: 0 });
      expect(res.headers.get("x-test-server-function")).toBe("signUp");
      const html = await res.text();
      // The result is in the form that was submitted; the other one shows its initial value.
      expect(readForm(html, 0)).toContain("Welcome Sanne");
      expect(readForm(html, 1)).toContain("Message: <!-- -->none");
      expect(readForm(html, 1)).toContain("Submitted: <!-- -->0");
    });

    test("the second form: only getServerFunctionResult(subscribe) gives a result", async () => {
      const res = await submitName("sanne@example.com", { formIndex: 1 });
      expect(res.headers.get("x-test-server-function")).toBe("subscribe");
      const html = await res.text();
      expect(readForm(html, 1)).toContain("Subscribed sanne@example.com");
      expect(readForm(html, 0)).toContain("Message: <!-- -->none");
    });

    test("the status per form: an error in the first gives 422, in the second 400", async () => {
      expect((await submitName("", { formIndex: 0 })).status).toBe(422);
      expect((await submitName("", { formIndex: 1 })).status).toBe(400);
    });

    test("on a GET no function ran", async () => {
      const res = await fetch(server.url + "/sign-up");
      expect(res.headers.get("x-test-server-function")).toBe("none");
    });

    test("a plain form ($ACTION_ID_, without useActionState): the function is recognised", async () => {
      const page = await (await fetch(server.url + "/plain-form")).text();
      const hiddenFields = readHiddenFields(readForm(page, 0));
      const names = hiddenFields.map(([name]) => name);
      expect(names.some((name) => name.startsWith("$ACTION_ID_"))).toBe(true);
      expect(names.some((name) => name.startsWith("$ACTION_REF_"))).toBe(false);

      const formData = new FormData();
      for (const [name, value] of [...hiddenFields, ["name", "Sanne"]]) formData.append(name!, value!);
      const res = await fetch(server.url + "/plain-form", {
        method: "POST",
        body: formData,
        headers: { origin: server.url },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("x-test-server-function")).toBe("rememberName");
      // The function returned undefined, but one did run: { result: undefined }, not undefined.
      expect(res.headers.get("x-test-has-result")).toBe("yes");
      // Without useActionState there is no formState for the hydration.
      expect(readPageSettings(await res.text()).formState).toBeUndefined();
    });

    test("an ordinary function instead of a server function: an error (500), not a silent undefined", async () => {
      expect((await fetch(server.url + "/result-of-ordinary-function")).status).toBe(500);
      await vi.waitFor(() => expect(server.log()).toContain("getServerFunctionResult()"));
    });
  });
});
