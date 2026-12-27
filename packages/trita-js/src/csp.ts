import { createHash } from "node:crypto";
import type { ResponseWithoutBody } from "./cache/cache-headers.ts";
import { getCurrentRequestScope, type RequestScope } from "./request-scope.ts";

/** CSP Level 3. A directive without sources, such as upgrade-insecure-requests, gets []. */
export type CspDirectiveName =
  | "default-src"
  | "script-src"
  | "script-src-elem"
  | "script-src-attr"
  | "style-src"
  | "style-src-elem"
  | "style-src-attr"
  | "img-src"
  | "media-src"
  | "font-src"
  | "connect-src"
  | "frame-src"
  | "child-src"
  | "worker-src"
  | "manifest-src"
  | "object-src"
  | "form-action"
  | "frame-ancestors"
  | "base-uri"
  | "sandbox"
  | "upgrade-insecure-requests"
  | "report-to"
  | "require-trusted-types-for"
  | "trusted-types";

/**
 * A Content Security Policy: the sources per directive. Trita.js adds what the page needs. A page with a policy
 * renders completely instead of streaming, and in dev the policy is only reported. Leave out 'strict-dynamic': it
 * ignores 'self', and then blocks the client entry.
 *
 *   { "script-src": ["'self'"], "object-src": ["'none'"], "base-uri": ["'none'"] }
 */
export type Csp = Partial<Record<CspDirectiveName, readonly string[]>>;

/** What one page loads, and form-action. The other directives are about the whole site. */
export type CspDirectiveForSrc =
  | "script-src"
  | "style-src"
  | "img-src"
  | "media-src"
  | "font-src"
  | "connect-src"
  | "frame-src"
  | "child-src"
  | "worker-src"
  | "manifest-src"
  | "object-src"
  | "form-action";

export type CspDirectiveForHash = "script-src" | "style-src";

const CLOSING_TAGS: Record<CspDirectiveForHash, RegExp> = { "script-src": /<\/script/i, "style-src": /<\/style/i };

/** In the order of CSP Level 3. The directives that are not here have none: without them everything is allowed. */
const FALLBACKS: Partial<Record<CspDirectiveName, CspDirectiveName[]>> = {
  "script-src": ["default-src"],
  "script-src-elem": ["script-src", "default-src"],
  "script-src-attr": ["script-src", "default-src"],
  "style-src": ["default-src"],
  "style-src-elem": ["style-src", "default-src"],
  "style-src-attr": ["style-src", "default-src"],
  "img-src": ["default-src"],
  "media-src": ["default-src"],
  "font-src": ["default-src"],
  "connect-src": ["default-src"],
  "frame-src": ["child-src", "default-src"],
  "child-src": ["default-src"],
  "worker-src": ["child-src", "script-src", "default-src"],
  "manifest-src": ["default-src"],
  "object-src": ["default-src"],
};

/** The browser reads these first for <script> and <style>. */
const ELEMENT_VARIANTS: Partial<Record<CspDirectiveName, CspDirectiveName>> = {
  "script-src": "script-src-elem",
  "style-src": "style-src-elem",
};

const HEADER = "content-security-policy";
const REPORT_ONLY_HEADER = "content-security-policy-report-only";

/**
 * A Content-Security-Policy header as an object, and {} without a header. Of a repeated directive the first counts, as
 * in the browser. For one policy: split a header with several at the commas first.
 */
export function parseCsp(headerValue: string | null | undefined): Csp {
  const directives = new Map<string, string[]>();
  for (const directive of (headerValue ?? "").split(";")) {
    const [name, ...sources] = directive.trim().split(/\s+/);
    if (name && !directives.has(name.toLowerCase())) directives.set(name.toLowerCase(), sources);
  }
  return Object.fromEntries(directives);
}

/** The policy as the value of a Content-Security-Policy header. */
export function formatCsp(policy: Csp): string {
  return Object.entries(policy)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");
}

export interface CspReport {
  /** The policy that was given to csp() or withCsp(). */
  readonly policy: Csp;
  /** What this page needs on top of it: the hashes of React's inline scripts, and what components added. */
  readonly sources: Csp;
}

/**
 * Sets the Content-Security-Policy of an HTML response, from the report. It gets the response that goes out, with the
 * headers so far.
 *
 *   setCspHeaders: (report, { headers }) => {
 *     headers.set("Content-Security-Policy", formatCsp(extendCsp(report.policy, report.sources)));
 *   }
 */
export type SetCspHeaders = (report: CspReport, response: ResponseWithoutBody) => void | Promise<void>;

export interface CspOptions {
  /** What every page may load. Trita.js adds what the page itself needs. */
  policy: Csp;
  /** Default setDefaultCspHeaders(). */
  setCspHeaders?: SetCspHeaders;
}

/** With a hash, a nonce or 'strict-dynamic' next to it, the browser ignores 'unsafe-inline'. */
const isUnsafeInlineInEffect = (sources: readonly string[]): boolean =>
  sources.includes("'unsafe-inline'") && !sources.some((source) => /^'(sha|nonce-|strict-dynamic)/.test(source));

/**
 * The policy with these sources added. It never becomes stricter: a new directive starts with what its fallback
 * allowed, and without a fallback nothing is added, because everything is allowed already.
 *
 *   extendCsp({ "default-src": ["'self'"] }, { "img-src": ["https://cdn.example.com"] });
 *   // { "default-src": ["'self'"], "img-src": ["'self'", "https://cdn.example.com"] }
 */
export function extendCsp(policy: Csp, sources: Csp): Csp {
  const directives = new Map(Object.entries(policy) as [CspDirectiveName, readonly string[]][]);
  const add = (name: CspDirectiveName, addedSources: readonly string[]) => {
    const current = directives.get(name)!;
    // A hash would switch 'unsafe-inline' off, for everything else inline that it allows now.
    const neededSources = isUnsafeInlineInEffect(current) ? addedSources.filter((source) => !source.startsWith("'sha")) : addedSources;
    directives.set(name, [...new Set([...current.filter((source) => !(source === "'none'" && current.length === 1)), ...neededSources])]);
  };
  for (const [directive, addedSources] of Object.entries(sources) as [CspDirectiveName, readonly string[]][]) {
    if (!addedSources.length) continue;
    const effectiveSources = [directive, ...(FALLBACKS[directive] ?? [])].map((name) => directives.get(name)).find(Boolean);
    const elementVariant = ELEMENT_VARIANTS[directive];
    if (elementVariant && directives.has(elementVariant)) add(elementVariant, addedSources);
    if (!effectiveSources) continue;
    if (!directives.has(directive)) directives.set(directive, effectiveSources);
    add(directive, addedSources);
  }
  return Object.fromEntries(directives);
}

/**
 * What Trita.js does without a setCspHeaders of your own: of a policy that is on the response already every directive
 * stays, and the missing ones are added. Call it in your own, to only add something.
 */
export function setDefaultCspHeaders({ policy, sources }: CspReport, { headers }: ResponseWithoutBody): void {
  // A comma separates policies, and the browser applies them all: so each one needs the sources.
  const completePolicies = (headers.get(HEADER) ?? "").split(",").map((value) => {
    const existingPolicy = parseCsp(value);
    // The existing directives first, and as they are.
    return formatCsp(extendCsp({ ...existingPolicy, ...policy, ...existingPolicy }, sources));
  });
  headers.set(HEADER, completePolicies.join(", "));
}

export interface CspInProgress {
  /** Puts the header on an HTML response. */
  complete(response: Response): Promise<Response>;
}

export function noteCspSource(scope: RequestScope, directive: CspDirectiveForSrc, source: string): void {
  const sources = scope.cspSourcesOfThisPage.get(directive) ?? new Set();
  scope.cspSourcesOfThisPage.set(directive, sources.add(source));
}

const pathsWarnedAboutMissingCspSources = new Set<string>();

/** The directives that decide about a source for this one: the first that the policy has counts. */
const directivesThatDecide = (directive: CspDirectiveName) =>
  [ELEMENT_VARIANTS[directive], directive, ...(FALLBACKS[directive] ?? [])].filter((name) => name !== undefined);

/** CSP 3, "scheme-part matches": a source also allows the secure variant of its scheme. */
const SCHEMES_ALLOWED_BY: Record<string, readonly string[]> = {
  http: ["http", "https"],
  ws: ["ws", "wss", "http", "https"],
  wss: ["wss", "https"],
};

/** CSP 3, "Does url match expression in origin?". Without a scheme it is that of the page, which is not known here: then every scheme counts. */
function doesCspSourceAllowUrl(allowed: string, url: URL): boolean {
  if (allowed === "*") return true;
  const parts = /^(?:([a-z][a-z0-9+.-]*):(?:\/\/|$))?(?:(\*|(?:\*\.)?[^:/*']+)(?::(\d+|\*))?(\/.*)?)?$/i.exec(allowed);
  if (!parts) return false;
  const [, scheme, host, port, pathname] = parts;
  const urlScheme = url.protocol.slice(0, -1);
  if (scheme && !(SCHEMES_ALLOWED_BY[scheme.toLowerCase()] ?? [scheme.toLowerCase()]).includes(urlScheme)) return false;
  if (!host) return true;
  const isHostAllowed = host.startsWith("*") ? url.hostname.endsWith(host.slice(1).toLowerCase()) : url.hostname === host.toLowerCase();
  const urlPort = url.port || (["https", "wss"].includes(urlScheme) ? "443" : "80");
  const isPortAllowed = port === undefined ? url.port === "" : port === "*" || port === urlPort;
  const isPathAllowed = !pathname || pathname === "/" || (pathname.endsWith("/") ? url.pathname.startsWith(pathname) : url.pathname === pathname);
  return isHostAllowed && isPortAllowed && isPathAllowed;
}

function isCspSourceAllowed(allowedSources: readonly string[], source: string): boolean {
  if (allowedSources.includes(source)) return true;
  if (source.startsWith("'sha")) return isUnsafeInlineInEffect(allowedSources);
  const url = URL.parse(source);
  return url ? allowedSources.some((allowed) => doesCspSourceAllowUrl(allowed, url)) : allowedSources.includes("*");
}

/** In dev, for setCspHeaders: the page would be blocked in production. */
function warnAboutMissingCspSources(headerValues: (string | null)[], sources: Csp, pathname: string): void {
  if (pathsWarnedAboutMissingCspSources.has(pathname)) return;
  const policies = headerValues.flatMap((value) => value?.split(",") ?? []).map(parseCsp);
  const missingSources = Object.entries(sources).flatMap(([directive, added]) =>
    added
      .filter((source) => source !== "'unsafe-eval'")
      .filter((source) =>
        policies.some((policy) => {
          const allowedSources = directivesThatDecide(directive as CspDirectiveName).map((name) => policy[name]).find(Boolean);
          return allowedSources && !isCspSourceAllowed(allowedSources, source);
        }),
      )
      .map((source) => `${directive} ${source}`),
  );
  if (!missingSources.length) return;
  pathsWarnedAboutMissingCspSources.add(pathname);
  console.warn(
    `[trita] The Content-Security-Policy of ${pathname} from setCspHeaders blocks what the page needs: ${missingSources.join(", ")}. ` +
      `Add report.sources to it: formatCsp(extendCsp(policy, report.sources)).`,
  );
}

/** A common limit of proxies for all response headers together; above it they answer with a 502. */
const LONG_CSP_HEADER_BYTES = 4096;
const pathsWarnedAboutLongCspHeader = new Set<string>();

/** In dev: otherwise this only shows in production, on the longest pages. */
export function warnAboutLongCspHeader(headerValue: string, pathname: string): void {
  const headerBytes = Buffer.byteLength(headerValue);
  if (headerBytes <= LONG_CSP_HEADER_BYTES || pathsWarnedAboutLongCspHeader.has(pathname)) return;
  pathsWarnedAboutLongCspHeader.add(pathname);
  const [longestName, ...longestSources] = headerValue
    .split("; ")
    .map((directive) => directive.split(" "))
    .reduce((longest, directive) => (directive.join(" ").length > longest.join(" ").length ? directive : longest));
  const advice = longestSources.some((source) => source.startsWith("'sha"))
    ? "Fewer inline scripts or styles with text of their own (addCspHashOfText()) make it shorter."
    : `Add the origin of a URL instead of the whole URL, such as addCspSrc("${longestName}", new URL(url).origin).`;
  console.warn(
    `[trita] The Content-Security-Policy of ${pathname} is ${headerBytes} bytes: a proxy may refuse it (nginx takes ` +
      `${LONG_CSP_HEADER_BYTES} bytes for all response headers by default, and answers a 502). Most of it is ` +
      `${longestName}, with ${longestSources.length} sources. ${advice}`,
  );
}

/** What React writes for a <Suspense> part that an inline script puts in its place. */
const PART_WAITING_FOR_SCRIPT = "<!--$?-->";
const pathsWarnedAboutHiddenParts = new Set<string>();

/** In dev, where the policy is only reported: in production the visitor keeps seeing the fallback. */
function warnAboutHiddenParts(html: ReadableStream<Uint8Array>, headerValue: string, pathname: string): ReadableStream<Uint8Array> {
  const policy = parseCsp(headerValue);
  const scriptSources = directivesThatDecide("script-src").map((name) => policy[name]).find(Boolean);
  if (!scriptSources || isUnsafeInlineInEffect(scriptSources)) return html;
  const decoder = new TextDecoder();
  let text = "";
  return html.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        text += decoder.decode(chunk, { stream: true });
        controller.enqueue(chunk);
      },
      flush() {
        if (!text.includes(PART_WAITING_FOR_SCRIPT) || pathsWarnedAboutHiddenParts.has(pathname)) return;
        pathsWarnedAboutHiddenParts.add(pathname);
        console.warn(
          `[trita] ${pathname}: React shows a <Suspense> part with an inline script, which the Content-Security-Policy blocks in ` +
            `production. That happens to an image inside both <ViewTransition> and <Suspense>. Give the image loading="lazy", ` +
            `or the <ViewTransition> default="none".`,
        );
      },
    }),
  );
}

/**
 * For an adapter: the Content-Security-Policy of this request. Call it inside the request scope, before the render:
 * a page with a policy renders completely, so that complete() knows everything the page added.
 */
export function startCsp({ policy, setCspHeaders }: CspOptions): CspInProgress {
  const scope = getCurrentRequestScope();
  if (!scope?.request) throw new Error("[trita] A Content Security Policy only works inside the request scope: add the request scope before it.");
  const { request } = scope;
  scope.csp = policy;

  return {
    async complete(response) {
      if (!/^text\/html\b/i.test(response.headers.get("content-type") ?? "")) return response;
      const isDev = import.meta.env?.DEV;
      const newResponse = new Response(response.body, { status: response.status, statusText: response.statusText, headers: response.headers });
      const { headers } = newResponse;
      // Of another csp() inside this one: under its real name again, as in production.
      if (scope.cspReportedInDev && headers.get(REPORT_ONLY_HEADER) === scope.cspReportedInDev) {
        if (!headers.has(HEADER)) headers.set(HEADER, scope.cspReportedInDev);
        headers.delete(REPORT_ONLY_HEADER);
      }
      // React evaluates code for its stack traces in dev.
      if (isDev) noteCspSource(scope, "script-src", "'unsafe-eval'");
      // Parts render in any order, and the header must be the same for every render.
      const sources: Csp = Object.fromEntries([...scope.cspSourcesOfThisPage].map(([directive, added]) => [directive, [...added].sort()]));
      await (setCspHeaders ?? setDefaultCspHeaders)({ policy, sources }, newResponse);
      if (!isDev) return newResponse;

      const { pathname } = new URL(request.url);
      const headerValue = headers.get(HEADER);
      if (setCspHeaders) warnAboutMissingCspSources([headerValue, headers.get(REPORT_ONLY_HEADER)], sources, pathname);
      if (headerValue === null) return newResponse;
      // In dev only reported: the console says what production would block.
      warnAboutLongCspHeader(headerValue, pathname);
      headers.delete(HEADER);
      headers.append(REPORT_ONLY_HEADER, headerValue);
      scope.cspReportedInDev = headers.get(REPORT_ONLY_HEADER)!;
      if (!newResponse.body) return newResponse;
      const { status, statusText } = newResponse;
      return new Response(warnAboutHiddenParts(newResponse.body, headerValue, pathname), { status, statusText, headers });
    },
  };
}

/**
 * The source that allows exactly this inline script or style. For fixed text in the policy itself; for text that is
 * only known during the render there is addCspHashOfText().
 */
export function cspHashOfText(text: string): string {
  // The HTML parser turns \r\n and \r into \n before the browser hashes.
  return `'sha256-${createHash("sha256").update(text.replace(/\r\n?/g, "\n")).digest("base64")}'`;
}

function addToThisPage(functionName: string, directive: CspDirectiveForSrc, source: string): void {
  const scope = getCurrentRequestScope();
  if (scope?.isInsideCacheResult) {
    throw new Error(
      `[trita] ${functionName} inside cacheResult(): on a hit the function does not run, and the source would not be added. Call it in the component that renders what needs it.`,
    );
  }
  if (scope) noteCspSource(scope, directive, source);
}

/**
 * Allows this inline <script> or <style> on the page that is being rendered. Call it in the server component that
 * renders the element, with exactly its text. Not for a <style> with precedence: React may merge its text.
 *
 *   addCspHashOfText("script-src", script.text);
 *   return <script dangerouslySetInnerHTML={{ __html: script.text }} />;
 */
export function addCspHashOfText(directive: CspDirectiveForHash, text: string): void {
  const functionName = `addCspHashOfText("${directive}")`;
  if (/^\s*'?sha(256|384|512)-[A-Za-z0-9+/_-]+={0,2}'?\s*$/.test(text)) {
    throw new Error(`[trita] ${functionName}: give the text of the element, not its hash: Trita.js computes the hash itself.`);
  }
  if (CLOSING_TAGS[directive].test(text)) {
    throw new Error(
      `[trita] ${functionName}: the text contains ${directive === "script-src" ? "</script" : "</style"}, which would end the element early. Refuse such text where it is entered.`,
    );
  }
  addToThisPage(functionName, directive, cspHashOfText(text));
}

function sourceOfUrl(directive: CspDirectiveForSrc, url: string): string {
  if (url.startsWith("/") && !url.startsWith("//")) return "'self'";
  const parsedUrl = URL.parse(url);
  const allowedProtocols = directive === "connect-src" ? ["https:", "http:", "wss:", "ws:"] : ["https:", "http:"];
  if (!parsedUrl || !allowedProtocols.includes(parsedUrl.protocol)) {
    throw new Error(
      `[trita] addCspSrc("${directive}", ${JSON.stringify(url)}): only a URL with ${allowedProtocols.join(", ")}, or a path on the site itself.`,
    );
  }
  // ; and , are separators in the header. CSP decodes the path before it compares.
  return parsedUrl.origin + parsedUrl.pathname.replaceAll(";", "%3B").replaceAll(",", "%2C");
}

/**
 * Allows what a component loads from this URL: that exact file, or everything below a URL that ends in /. Only https:
 * and http: (connect-src also wss: and ws:), or a path on the site itself.
 *
 *   addCspSrc("frame-src", url);
 *   return <iframe src={url} title="Video" />;
 */
export function addCspSrc(directive: CspDirectiveForSrc, url: string): void {
  addToThisPage(`addCspSrc("${directive}")`, directive, sourceOfUrl(directive, url));
}
