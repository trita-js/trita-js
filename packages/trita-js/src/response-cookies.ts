import { getCurrentRequestScope } from "./request-scope.ts";

export interface ResponseCookieOptions {
  /** Default "/": the whole site. */
  path?: string;
  /** Also for its subdomains. Default: only this host. */
  domain?: string;
  /** 0 removes the cookie. Without this and expires, it goes when the browser closes. */
  maxAgeSeconds?: number;
  expires?: Date;
  /** JavaScript in the browser cannot read it. */
  httpOnly?: boolean;
  /** Only over https. */
  secure?: boolean;
  sameSite?: "Strict" | "Lax" | "None";
  partitioned?: boolean;
}

export interface ResponseCookie {
  name: string;
  /** Null for a cookie that this removes. */
  value: string | null;
  header: string;
}

/** A token (RFC 9110, 5.6.2). */
const COOKIE_NAME = /^[\w!#$%&'*+.^`|~-]+$/;
const ATTRIBUTE_VALUE = /^[\x20-\x3a\x3c-\x7e]*$/;

/**
 * Sets a cookie on the response of the server function that calls it, also with redirect() and for a form without
 * JavaScript. After it, getRequestCookie() gives the new value. An error or notFound() sends no cookies.
 *
 *   setResponseCookie("session", session.id, { httpOnly: true, secure: true, sameSite: "Lax" });
 *   setResponseCookie("session", "", { maxAgeSeconds: 0 }); // removes it
 */
export function setResponseCookie(name: string, value: string, options: ResponseCookieOptions = {}): void {
  const functionName = `setResponseCookie("${name}")`;
  const scope = getCurrentRequestScope();
  if (scope?.isInsideCacheResult) {
    throw new Error(`[trita] ${functionName} inside cacheResult(): it does not run when the data comes from the cache. Call it outside cacheResult().`);
  }
  if (!scope?.isInServerFunction) {
    throw new Error(`[trita] ${functionName}: only in a server function, before it returns. In a handler, set the cookie on its response.`);
  }
  const { path = "/", domain, maxAgeSeconds, expires, httpOnly, secure, sameSite, partitioned } = options;
  if (!COOKIE_NAME.test(name)) throw new TypeError(`[trita] ${functionName}: this name has characters that a cookie name cannot have.`);
  for (const [option, text] of Object.entries({ path, domain })) {
    if (text !== undefined && !ATTRIBUTE_VALUE.test(text)) throw new TypeError(`[trita] ${functionName}: ${option} has characters that a cookie cannot have.`);
  }
  if (maxAgeSeconds !== undefined && !Number.isFinite(maxAgeSeconds)) {
    throw new TypeError(`[trita] ${functionName}: maxAgeSeconds must be a finite number.`);
  }
  if ((sameSite === "None" || partitioned) && !secure) {
    throw new TypeError(`[trita] ${functionName}: a browser refuses sameSite: "None" and partitioned without secure: true.`);
  }

  const attributes = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`];
  if (domain) attributes.push(`Domain=${domain}`);
  if (maxAgeSeconds !== undefined) attributes.push(`Max-Age=${Math.floor(maxAgeSeconds)}`);
  if (expires) attributes.push(`Expires=${expires.toUTCString()}`);
  if (httpOnly) attributes.push("HttpOnly");
  if (secure) attributes.push("Secure");
  if (sameSite) attributes.push(`SameSite=${sameSite}`);
  if (partitioned) attributes.push("Partitioned");

  // Max-Age wins from Expires (RFC 6265, 5.3).
  const isRemoved = maxAgeSeconds !== undefined ? maxAgeSeconds < 1 : !!expires && expires.getTime() <= Date.now();
  const key = [name, domain, path].join(";");
  scope.responseCookies ??= new Map();
  scope.responseCookies.delete(key); // so that the last one set is also the last one in the Map
  scope.responseCookies.set(key, { name, value: isRemoved ? null : value, header: attributes.join("; ") });
}

/** Undefined: this request did not set it. */
export const findResponseCookie = (name: string): ResponseCookie | undefined =>
  [...(getCurrentRequestScope()?.responseCookies?.values() ?? [])].findLast((cookie) => cookie.name === name);

export function appendResponseCookies(headers: Headers): void {
  for (const { header } of getCurrentRequestScope()?.responseCookies?.values() ?? []) headers.append("Set-Cookie", header);
}
