import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBuilder } from "vite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { MAXIMUM_REQUEST_BODY_BYTES, SERVER_FUNCTIONS_PATH } from "@/server-settings";

/** The folder of the app: the build goes to dist/ in it, and the server starts in it. */
const root = fileURLToPath(new URL("..", import.meta.url));

/*
 * A production build of the site, started as a real Node server with its own production server, and then
 * every page that can be reached from /. That way the test catches what breaks the site without the
 * build failing: a dead link, a link to a heading that does not exist (anymore), and a page without a
 * title or description. The start page links to the docs for Hono and for fetch, and the sidebar is on every page of those,
 * so every page from content/navigation.ts comes by, for each base.
 * Besides that, everything the server does: caching, 404, the form without JavaScript, CSRF, the size of
 * a body, the search and the assets.
 */
let server: ChildProcess | undefined;
let baseUrl = "";

beforeAll(async () => {
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
  // Like `vite build`: NODE_ENV production (Vitest sets "test", and then JSX becomes development JSX).
  const nodeEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    // configLoader "native", like `vite build` in package.json.
    const builder = await createBuilder({ root, mode: "production", logLevel: "error", configLoader: "native" });
    await builder.buildApp();
  } finally {
    process.env.NODE_ENV = nodeEnvironment;
  }

  server = spawn(process.execPath, [path.join(root, "dist/rsc/server.js")], {
    cwd: root, // the app serves its assets from ./dist/client, relative to where it starts
    env: { ...process.env, PORT: "0", NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  server.stderr!.on("data", (chunk) => (output += chunk));
  baseUrl = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 15_000);
    server!.stdout!.on("data", (chunk) => {
      output += chunk;
      const port = /listening on:? http:\/\/localhost:(\d+)/i.exec(output)?.[1];
      if (port) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${port}`);
      }
    });
    server!.on("exit", (code) => reject(new Error(`server stopped (${code}):\n${output}`)));
  });
}, 120_000);

afterAll(() => {
  server?.kill("SIGTERM");
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
});

interface Page {
  path: string;
  status: number;
  html: string;
  /** All ids on the page: the targets of a link with #. */
  ids: Set<string>;
  /** All links to this site: "/client-components", "/client-components#props", "#props". */
  internalLinks: string[];
}

/** The characters that React escapes in an attribute, back to text. */
function decodeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/**
 * Fetches the pages starting from `startPaths`, along every internal link, every page once. A page that
 * does not return 200 also goes in the list (the test reports it), but its links are not followed.
 */
async function crawl(startPaths: string[]): Promise<Map<string, Page>> {
  const pages = new Map<string, Page>();
  const queue = [...startPaths];
  while (queue.length > 0) {
    const pagePath = queue.shift()!;
    if (pages.has(pagePath)) continue;
    const res = await fetch(baseUrl + pagePath);
    const html = await res.text();
    if (res.status !== 200) {
      pages.set(pagePath, { path: pagePath, status: res.status, html, ids: new Set(), internalLinks: [] });
      continue;
    }
    const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => decodeHtml(id!)));
    // Only <a>: <link href> points to CSS and JavaScript, not to pages.
    const internalLinks = [...html.matchAll(/<a\s[^>]*?href="((?:\/|#)[^"]*)"/g)].map(([, href]) => decodeHtml(href!));
    pages.set(pagePath, { path: pagePath, status: res.status, html, ids, internalLinks });
    for (const link of internalLinks) {
      const linkPath = link.split("#")[0];
      if (linkPath && !pages.has(linkPath)) queue.push(linkPath);
    }
  }
  return pages;
}

test("every page: 200, a title and a description, and every internal link and every anchor exists", async () => {
  // Also a search page with many hits: then the links in the results are checked too.
  const pages = await crawl(["/", "/hono/search?q=server", "/fetch/search?q=server"]);
  expect([...pages.keys()]).toEqual(expect.arrayContaining(["/", "/hono", "/fetch", "/hono/client-components", "/fetch/api", "/hono/search?q=server"]));

  const problems: string[] = [];
  for (const page of pages.values()) {
    if (page.status !== 200) {
      const linkedFrom = [...pages.values()].filter((other) => other.internalLinks.some((link) => link.split("#")[0] === page.path));
      problems.push(`${page.path}: ${page.status}, linked from ${linkedFrom.map((other) => other.path).join(", ")}`);
      continue;
    }
    const title = /<title>([^<]*)<\/title>/.exec(page.html)?.[1] ?? "";
    if (!title || title.includes("undefined")) problems.push(`${page.path}: no title (export const title)`);
    if (!/<meta name="description" content="[^"]+"/.test(page.html)) {
      problems.push(`${page.path}: no description (export const description)`);
    }
    for (const link of page.internalLinks) {
      const [linkPath, anchor] = link.split("#");
      const target = linkPath ? pages.get(linkPath) : page;
      if (!target || target.status !== 200) continue; // already reported as a page that does not exist
      if (anchor && !target.ids.has(anchor)) problems.push(`${page.path}: link ${link} points to a heading that does not exist`);
    }
  }
  expect(problems).toEqual([]);
});

test("the title of a page has a link to itself, and is the first under On this page", async () => {
  const html = await (await fetch(baseUrl + "/hono/forms")).text();
  expect(html).toMatch(/<h1 id="forms-and-server-functions">.*? <a href="#forms-and-server-functions" class="heading-link"/);
  expect(/<nav aria-label="On this page".*?<a href="([^"]*)"/s.exec(html)?.[1]).toBe("#forms-and-server-functions");
});

test("the start page and the pages of the docs have the search box, the switch between light and dark, the license, and link to GitHub and npm", async () => {
  for (const path of ["/", "/hono", "/fetch/forms"]) {
    const html = await (await fetch(baseUrl + path)).text();
    expect(html).toContain('role="search"');
    expect(html).toMatch(/<button[^>]*aria-label="Switch between light and dark"/);
    expect(html).toContain("MIT License");
    expect(html).toContain('href="https://github.com/trita-js/trita-js"');
    expect(html).toContain('href="https://www.npmjs.com/package/trita-js"');
  }
});

test("every page in the sitemap has a title of its own, and the same title and description for Open Graph", async () => {
  const sitemap = await (await fetch(baseUrl + "/sitemap.xml")).text();
  const paths = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, url]) => new URL(url!).pathname);
  const titles = await Promise.all(
    paths.map(async (path) => {
      const html = await (await fetch(baseUrl + path)).text();
      const contentOf = (name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1];
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
      expect(contentOf("og:title"), path).toBe(title);
      expect(contentOf("og:description"), path).toBe(contentOf("description"));
      expect(new URL(contentOf("og:url")!).pathname, path).toBe(path);
      return title;
    }),
  );
  expect(titles.length).toBeGreaterThan(20); // not an empty sitemap
  expect(titles.filter((title, index) => titles.indexOf(title) !== index)).toEqual([]);
});

test("every block of code has a button that copies it", async () => {
  for (const path of ["/", "/hono/installation", "/fetch/production"]) {
    const html = await (await fetch(baseUrl + path)).text();
    const codeBlocks = html.match(/<pre[\s>]/g)!;
    expect(html.match(/<button[^>]*aria-label="Copy code"/g), path).toHaveLength(codeBlocks.length);
  }
});

test("Hono and fetch: every page exists for both, and links to the other only in the switch", async () => {
  const pages = await crawl(["/"]);
  const problems: string[] = [];
  const pathsOf = (base: string) => [...pages.keys()].filter((path) => path.split("/")[1] === base).map((path) => path.slice(base.length + 1));
  expect(pathsOf("hono").length).toBeGreaterThan(15);
  expect(pathsOf("hono").toSorted()).toEqual(pathsOf("fetch").toSorted());
  for (const [base, otherBase] of [["hono", "fetch"], ["fetch", "hono"]] as const) {
    for (const path of pathsOf(base)) {
      const page = pages.get(`/${base}${path}`)!;
      const linksToOther = page.internalLinks.filter((link) => link.split("/")[1] === otherBase);
      if (linksToOther.join() !== `/${otherBase}${path}`) problems.push(`${page.path}: links to ${linksToOther.join(", ")}`);
    }
  }
  expect(problems).toEqual([]);
});

test("Hono and fetch: a page has the text and code of its own base only, also in its search results", async () => {
  const textOf = async (path: string) => (await (await fetch(baseUrl + path)).text()).replace(/<[^>]+>/g, "");
  const honoPage = await textOf("/hono/caching-pages");
  expect(honoPage).toContain("app.use(httpCacheHeaders())");
  expect(honoPage).not.toContain("withHttpCacheHeaders");
  const fetchPage = await textOf("/fetch/caching-pages");
  expect(fetchPage).toContain("withHttpCacheHeaders");
  expect(fetchPage).not.toContain("app.use(");
  const query = "?q=runInRequestScope";
  expect(await textOf(`/fetch/search/results${query}`)).toContain("/fetch/caching-pages");
  expect(await textOf(`/hono/search/results${query}`)).not.toContain("caching-pages");
});

test("Installation: every command for each package manager, and only npm shows until the visitor chooses", async () => {
  const html = await (await fetch(`${baseUrl}/fetch/installation`)).text();
  const blocks = [...html.matchAll(/<div( hidden="")?><div[^>]*><pre.*?<\/pre>/gs)].map(([block, hidden]) => ({
    isHidden: hidden !== undefined,
    text: block.replace(/<[^>]+>/g, ""),
  }));
  expect(blocks).toHaveLength(3 * 4);
  expect(blocks.filter(({ isHidden }) => !isHidden).every(({ text }) => text.startsWith("npm "))).toBe(true);
  expect(blocks.filter(({ isHidden }) => !isHidden)).toHaveLength(3);
  expect(blocks.map(({ text }) => text)).toContain("bun run build\nbun run start");
});

test("Content Security Policy: every script that runs inline is allowed by its hash, and no page has a nonce", async () => {
  const problems: string[] = [];
  for (const pagePath of [...(await crawl(["/"])).keys(), "/hono/search?q=cache", "/does-not-exist", "/fetch/does-not-exist"]) {
    const res = await fetch(baseUrl + pagePath);
    const policy = res.headers.get("content-security-policy") ?? "";
    const scriptSources = /script-src ([^;]*)/.exec(policy)?.[1]?.split(" ") ?? [];
    if (!scriptSources.includes("'self'")) problems.push(`${pagePath}: no script-src 'self' in "${policy}"`);
    if (policy.includes("'nonce-")) problems.push(`${pagePath}: a nonce in "${policy}"`);
    for (const [, attributes, text] of (await res.text()).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\bsrc=|type="application\/(?:ld\+)?json"/.test(attributes!)) continue;
      const hash = `'sha256-${createHash("sha256").update(text!).digest("base64")}'`;
      if (!scriptSources.includes(hash)) problems.push(`${pagePath}: not allowed: <script${attributes}>${text!.slice(0, 40)}…`);
    }
  }
  expect(problems).toEqual([]);
});

test("a page that does not exist: 404, with the sidebar of the docs it is in", async () => {
  expect((await fetch(baseUrl + "/does-not-exist")).status).toBe(404);
  const inDocs = await fetch(baseUrl + "/fetch/does-not-exist");
  expect(inDocs.status).toBe(404);
  expect(await inDocs.text()).toContain('href="/fetch/caching-data"');
});

test("a slash at the end: a redirect to the page without it, with the same query", async () => {
  const redirectOf = async (pagePath: string) => {
    const res = await fetch(baseUrl + pagePath, { redirect: "manual" });
    return [res.status, res.headers.get("location")];
  };
  expect(await redirectOf("/hono/forms/")).toEqual([301, `${baseUrl}/hono/forms`]);
  expect(await redirectOf("/hono/search/?q=cache")).toEqual([301, `${baseUrl}/hono/search?q=cache`]);
  expect(await redirectOf("/")).toEqual([200, null]);
});

describe("for search engines", () => {
  test("/robots.txt: everything except the search results of the search box, with the sitemap", async () => {
    const res = await fetch(`${baseUrl}/robots.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=86400");
    // Without PUBLIC_URL: the origin of the request.
    expect(await res.text()).toBe(`User-agent: *\nDisallow: /hono/search/results\nDisallow: /fetch/search/results\n\nSitemap: ${baseUrl}/sitemap.xml\n`);
  });

  test("/sitemap.xml: every canonical page, with an absolute URL", async () => {
    const res = await fetch(`${baseUrl}/sitemap.xml`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const xml = await res.text();
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
    const locations = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, location]) => location);
    // Exactly the pages that name themselves as canonical: one that is (nearly) the same for Hono and fetch is in it once.
    const canonicalUrls = [...(await crawl(["/"])).values()].map((page) => /<link rel="canonical" href="([^"]+)"/.exec(page.html)?.[1] ?? "no canonical");
    expect(locations.toSorted()).toEqual([...new Set(canonicalUrls)].toSorted());
    expect(locations).toContain(`${baseUrl}/fetch/caching-pages`);
    expect(locations).not.toContain(`${baseUrl}/fetch/client-components`);
    expect(locations).not.toContain(`${baseUrl}/fetch/how-it-works`);
    expect(locations[0]).toBe(`${baseUrl}/`);
  });
});

describe("canonical and Open Graph", () => {
  test("a page: canonical and og:url with its own path, og:title and og:description", async () => {
    const html = await (await fetch(`${baseUrl}/hono/client-components`)).text();
    expect(html).toContain(`<link rel="canonical" href="${baseUrl}/hono/client-components"/>`);
    expect(html).toContain(`<meta property="og:url" content="${baseUrl}/hono/client-components"/>`);
    expect(html).toContain('<meta property="og:title" content="Client components · Trita.js"/>');
    expect(html).toMatch(/<meta property="og:description" content="[^"]+"\/>/);
  });

  test("the start page: structured data with the name of the site, and only there", async () => {
    const structuredDataOf = async (pagePath: string) =>
      /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(await (await fetch(baseUrl + pagePath)).text())?.[1];
    expect(JSON.parse((await structuredDataOf("/"))!)).toEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Trita.js",
      alternateName: "trita-js",
      url: `${baseUrl}/`,
    });
    expect(await structuredDataOf("/hono")).toBeUndefined();
  });

  test("a page that is nearly the same for Hono and fetch: both name the one for Hono, without a base in the title", async () => {
    for (const base of ["hono", "fetch"]) {
      const html = await (await fetch(`${baseUrl}/${base}/how-it-works`)).text();
      expect(html).toContain(`<link rel="canonical" href="${baseUrl}/hono/how-it-works"/>`);
      expect(html).toContain("<title>How Trita.js works · Trita.js</title>");
    }
  });

  test("search and the 404: no canonical, because they have no address of their own", async () => {
    for (const pagePath of ["/hono/search?q=client", "/does-not-exist"]) {
      const html = await (await fetch(baseUrl + pagePath)).text();
      expect(html, pagePath).not.toContain('rel="canonical"');
      expect(html, pagePath).not.toContain('property="og:url"');
    }
  });
});

describe("live examples", () => {
  test("Client components: the page hydrates as one tree, with its payload and the client entry", async () => {
    // The settings and the payload as JSON blocks, which do not run: the policy does not concern them.
    const html = await (await fetch(`${baseUrl}/hono/client-components`)).text();
    expect(html).not.toContain("<trita-island");
    expect(html).toContain('<script type="application/json" id="trita-page-settings">');
    expect(html).toContain('<script type="application/json" data-trita-payload>');
    expect(html).toMatch(/<script[^>]*type="module"[^>]*src="\/assets\/[^"]+\.js"/);
    expect(html.endsWith("</body></html>")).toBe(true);
  });

  test("Reading the URL: the server renders the color from ?color=, an unknown one becomes blue", async () => {
    const red = (await (await fetch(`${baseUrl}/hono/reading-the-url?color=red`)).text()).replaceAll("<!-- -->", "");
    expect(red).toContain("<strong>red</strong>");
    expect(red).toMatch(/<a href="\?color=red#the-url-as-state" aria-current="true"/);
    const unknown = (await (await fetch(`${baseUrl}/hono/reading-the-url?color=purple`)).text()).replaceAll("<!-- -->", "");
    expect(unknown).toContain("<strong>blue</strong>");
  });

  describe("Forms without JavaScript: a POST to /forms", () => {
    /** The form as a browser without JavaScript submits it: the hidden fields from React, and the title. */
    async function submitWithoutJavaScript(title: string, headers: Record<string, string> = { origin: baseUrl }) {
      const html = await (await fetch(`${baseUrl}/hono/forms`)).text();
      const form = /<form class="not-prose[^"]*"[^>]*>([\s\S]*?)<\/form>/.exec(html)?.[1] ?? "";
      const formData = new FormData();
      for (const [, name, value] of form.matchAll(/<input type="hidden" name="([^"]+)"(?: value="([^"]*)")?/g)) {
        formData.append(decodeHtml(name!), decodeHtml(value ?? ""));
      }
      expect([...formData.keys()].some((name) => name.startsWith("$ACTION_"))).toBe(true);
      formData.append("title", title);
      const res = await fetch(`${baseUrl}/hono/forms`, { method: "POST", body: formData, headers });
      return { res, html: (await res.text()).replaceAll("<!-- -->", "") };
    }

    test("a title: the slug in the page, not in a cache", async () => {
      const { res, html } = await submitWithoutJavaScript("Crème brûlée at the café");
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(html).toContain('<code class="font-mono">creme-brulee-at-the-cafe</code>');
      expect(html).toContain('value="Crème brûlée at the café"');
    });

    test("no title: 422 with the message", async () => {
      const { res, html } = await submitWithoutJavaScript("   ");
      expect(res.status).toBe(422);
      expect(html).toContain("Enter a title.");
    });

    test("from another site: 403 (csrf)", async () => {
      const { res } = await submitWithoutJavaScript("Crème brûlée at the café", { origin: "https://elsewhere.example" });
      expect(res.status).toBe(403);
    });
  });
});

describe("compression", () => {
  const encodingOf = (res: Response) => res.headers.get("content-encoding");

  test("a hashed asset: compressed for whoever accepts it, unpacked otherwise", async () => {
    const html = await (await fetch(`${baseUrl}/`)).text();
    for (const assetPath of [/(\/assets\/[^"]+\.js)"/.exec(html)![1]!, /(\/assets\/[^"]+\.css)"/.exec(html)![1]!]) {
      const unpacked = await fetch(baseUrl + assetPath, { headers: { "accept-encoding": "identity" } });
      const content = await unpacked.text();
      expect(encodingOf(unpacked)).toBeNull();
      expect(unpacked.headers.get("vary")).toMatch(/accept-encoding/i);
      const gzipped = await fetch(baseUrl + assetPath, { headers: { "accept-encoding": "gzip" } });
      expect(encodingOf(gzipped)).toBe("gzip");
      expect(gzipped.headers.get("vary")).toMatch(/accept-encoding/i);
      expect(await gzipped.text()).toBe(content); // fetch unpacks it
    }
  });

  test("the search and the 404: compressed while they are sent", async () => {
    const search = await fetch(`${baseUrl}/hono/search?q=cache`, { headers: { "accept-encoding": "gzip, br" } });
    expect(encodingOf(search)).toBe("gzip");
    expect(search.headers.get("content-length")).toBeNull();
    expect(await search.text()).toContain("<title>Search: cache · Trita.js</title>");
    const notFound = await fetch(`${baseUrl}/does-not-exist`, { headers: { "accept-encoding": "gzip" } });
    expect(notFound.status).toBe(404);
    expect(encodingOf(notFound)).toBe("gzip");
    expect(await notFound.text()).toContain("<title>");
    const unpacked = await fetch(`${baseUrl}/hono/search?q=cache`, { headers: { "accept-encoding": "identity" } });
    expect(encodingOf(unpacked)).toBeNull();
    await unpacked.text();
  });

  test("a page: compressed while it is sent, unpacked for whoever does not accept that", async () => {
    const unpacked = await fetch(`${baseUrl}/hono/caching-data`, { headers: { "accept-encoding": "identity" } });
    expect(encodingOf(unpacked)).toBeNull();
    expect(unpacked.headers.get("vary")).toMatch(/accept-encoding/i);
    const html = await unpacked.text();
    const compressed = await fetch(`${baseUrl}/hono/caching-data`, { headers: { "accept-encoding": "gzip" } });
    expect(encodingOf(compressed)).toBe("gzip");
    expect(compressed.headers.get("vary")).toMatch(/accept-encoding/i);
    expect(await compressed.text()).toBe(html); // fetch unpacks it
  });
});

describe("the server", () => {
  test("a hashed asset may stay in the cache for a year; an unknown one gets the 404 page", async () => {
    const html = await (await fetch(`${baseUrl}/`)).text();
    const assetPath = /(\/assets\/[^"]+\.js)"/.exec(html)![1]!;
    const asset = await fetch(baseUrl + assetPath);
    expect(asset.status).toBe(200);
    // A year and immutable is what counts.
    expect(asset.headers.get("cache-control")).toMatch(/max-age=31536000/);
    expect(asset.headers.get("cache-control")).toMatch(/immutable/);
    const unknown = await fetch(`${baseUrl}/assets/does-not-exist.js`);
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain("<title>");
  });

  test("a file from public/ after its five minutes: an ETag, and 304 without a body when it did not change", async () => {
    const favicon = await fetch(`${baseUrl}/favicon.svg`);
    await favicon.text();
    const entityTag = favicon.headers.get("etag");
    expect(entityTag).toMatch(/^(W\/)?"[^"]+"$/);
    // As a browser asks again: fetch() itself would add Cache-Control: no-cache to a conditional request (Fetch
    // standard), and then a server rightly sends the whole file.
    const notModified = await fetch(`${baseUrl}/favicon.svg`, {
      headers: { "if-none-match": entityTag!, "cache-control": "max-age=0" },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(entityTag);
    expect(notModified.headers.get("cache-control")).toMatch(/max-age=300\b/);
    expect(await notModified.text()).toBe("");
    const changed = await fetch(`${baseUrl}/favicon.svg`, { headers: { "if-none-match": '"something-else"' } });
    expect(changed.status).toBe(200);
    await changed.text();
  });

  test("a file from public/: served with its own name, five minutes in the cache, and linked from the page", async () => {
    const html = await (await fetch(`${baseUrl}/`)).text();
    expect(html).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml"/>');
    const favicon = await fetch(`${baseUrl}/favicon.svg`);
    expect(favicon.status).toBe(200);
    expect(favicon.headers.get("content-type")).toMatch(/^image\/svg\+xml/);
    expect(await favicon.text()).toContain("<svg");
    // Five minutes, and not immutable, is what counts.
    expect(favicon.headers.get("cache-control")).toMatch(/max-age=300\b/);
    expect(favicon.headers.get("cache-control")).not.toMatch(/immutable/);
    // A path without a file still goes to the routes: the 404 page.
    const unknown = await fetch(`${baseUrl}/does-not-exist.txt`);
    expect(unknown.status).toBe(404);
    expect(await unknown.text()).toContain("<title>");
  });

  test("the web app manifest from public/: linked from the page, its own content type, with the icons", async () => {
    const html = await (await fetch(`${baseUrl}/`)).text();
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest"/>');
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>');
    expect(html).toContain('<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#09090b"/>');
    const res = await fetch(`${baseUrl}/manifest.webmanifest`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^application\/manifest\+json/);
    const manifest = (await res.json()) as { short_name: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] };
    expect(manifest).toMatchObject({ short_name: "Trita.js", start_url: "/" });
    // PNGs of 192 and 512, and a maskable one: what browsers need to install it.
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    // Every icon exists, as a PNG; and the Apple touch icon too.
    for (const src of [...manifest.icons.map((icon) => icon.src), "/apple-touch-icon.png"]) {
      const icon = await fetch(baseUrl + src);
      expect(icon.status).toBe(200);
      expect(icon.headers.get("content-type")).toBe("image/png");
    }
  });

  test("a page: a day in a shared cache, and 304 for a browser that asks again", async () => {
    const page = await fetch(`${baseUrl}/hono/client-components`);
    expect(page.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=86400");
    await page.text();
    const notModified = await fetch(`${baseUrl}/hono/client-components`, {
      headers: { "if-none-match": page.headers.get("etag")!, "cache-control": "max-age=0" },
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("etag")).toBe(page.headers.get("etag"));
  });

  test("a 404 is not for a shared cache: there is no end to the addresses that do not exist", async () => {
    expect((await fetch(`${baseUrl}/does-not-exist`)).headers.get("cache-control")).toBe("private, no-store");
  });

  test("a server function call with a body that is too large: 413", async () => {
    const res = await fetch(baseUrl + SERVER_FUNCTIONS_PATH, {
      method: "POST",
      body: "x".repeat(MAXIMUM_REQUEST_BODY_BYTES + 1),
      headers: { origin: baseUrl, "content-type": "text/plain" },
    });
    expect(res.status).toBe(413);
  });
});

describe("search", () => {
  test("/hono/search?q=…: a plain page with the hits as links to the heading, not for search engines", async () => {
    const res = await fetch(`${baseUrl}/hono/search?q=${encodeURIComponent("memoizePerRequest cache")}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex"/>');
    expect(html).toContain('href="/hono/caching-data#ask-once-per-request"');
    expect(html).toMatch(/<mark[^>]*>memoizePerRequest<\/mark>/);
    // The search box is filled in, also without JavaScript.
    expect(html).toMatch(/<input[^>]*name="q"[^>]*value="memoizePerRequest cache"/);
  });

  test("no hits, or no search query: a message", async () => {
    // React puts <!-- --> between text and a value; those do not count here.
    const textOf = async (path: string) => (await (await fetch(baseUrl + path)).text()).replaceAll("<!-- -->", "");
    expect(await textOf("/hono/search?q=qwertyuiop")).toContain("Nothing found for “qwertyuiop”");
    expect(await textOf("/hono/search")).toContain("Type one or more words");
  });

  test("/hono/search/results?q=…: only the results, as a server component for the search box", async () => {
    const res = await fetch(`${baseUrl}/hono/search/results?q=hydrates`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/x-component");
    expect(res.headers.get("x-trita-build")).toBeTruthy();
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const payload = await res.text();
    expect(payload).toContain('"/hono/how-it-works');
    expect(payload).not.toContain("<!DOCTYPE");
  });

  test("the search box: without JavaScript a GET form to /search", async () => {
    const html = await (await fetch(`${baseUrl}/hono/caching-data`)).text();
    const form = /<form [^>]*>/.exec(html)?.[0] ?? "";
    expect(form).toContain('action="/hono/search"');
    expect(form).toContain('method="get"');
    expect(form).toContain('role="search"');
  });
});
