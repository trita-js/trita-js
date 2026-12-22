/**
 * Read one way everywhere: with rules of their own, one reader could take a page as personal while another stores it
 * for everyone.
 */

export const SHARED_CACHE_CONTROL_HEADERS = ["cdn-cache-control", "cache-control"] as const;

/** A Cache-Control as an object. true: a directive without a value. */
export interface CacheControlDirectives {
  "max-age"?: number;
  "s-maxage"?: number;
  "stale-while-revalidate"?: number;
  "stale-if-error"?: number;
  [directive: string]: string | number | true | undefined;
}

const DIRECTIVES_IN_SECONDS = new Set(["max-age", "s-maxage", "stale-while-revalidate", "stale-if-error"]);

const secondsOf = (value: string | true): number | undefined =>
  typeof value === "string" && /^\d+$/.test(value) ? Number(value) : undefined;

/**
 * Reads a Cache-Control. Names in lowercase, and of a repeated directive the first counts. A lifetime that is not a
 * whole number of seconds is left out.
 *
 *   parseCacheControl("public, s-maxage=60"); // { public: true, "s-maxage": 60 }
 */
export function parseCacheControl(headerValue: string | null | undefined): CacheControlDirectives {
  const directives = new Map<string, string | number | true | undefined>();
  // A comma inside quotes stays in the value.
  for (const [, name, quotedValue, tokenValue] of (headerValue ?? "").matchAll(/([^\s,=]+)\s*(?:=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]*)))?/g)) {
    const directive = name!.toLowerCase();
    if (directives.has(directive)) continue;
    const value = quotedValue?.replace(/\\(.)/g, "$1") ?? tokenValue ?? true;
    directives.set(directive, DIRECTIVES_IN_SECONDS.has(directive) ? secondsOf(value) : value);
  }
  return Object.fromEntries([...directives].filter(([, value]) => value !== undefined));
}

/** RFC 9111, 1.2.2: what a cache makes of a longer time. */
const LONGEST_SECONDS = 2 ** 31;

/** The opposite of parseCacheControl(). undefined leaves a directive out; seconds are rounded down, and never below 0. */
export function formatCacheControl(directives: CacheControlDirectives): string {
  return Object.entries(directives)
    .filter(([, value]) => value !== undefined)
    .map(([directive, value]) => {
      if (value === true) return directive;
      if (typeof value === "number") return `${directive}=${Math.floor(Math.min(Math.max(value || 0, 0), LONGEST_SECONDS))}`;
      return `${directive}="${value!.replace(/["\\]/g, "\\$&")}"`;
    })
    .join(", ");
}

export const isPrivateOrNoStore = (directives: CacheControlDirectives): boolean =>
  directives["private"] !== undefined || directives["no-store"] !== undefined;

/** Each field on its own, because each cache reads only its own. */
export function mayAnySharedCacheStore(headers: Headers): boolean {
  return SHARED_CACHE_CONTROL_HEADERS.some((name) => {
    const directives = parseCacheControl(headers.get(name));
    if (isPrivateOrNoStore(directives)) return false;
    return directives["public"] !== undefined || (directives["s-maxage"] ?? 0) > 0 || (directives["max-age"] ?? 0) > 0;
  });
}
