import type { Csp } from "trita-js/server";

/** Only behind a proxy that ends TLS, if visitors cannot reach the app around it. */
export const TRUST_PROXY = process.env.TRUST_PROXY === "true";

/** A page only changes with a new version of the site, and that starts with an empty shared cache. */
export const PAGE_LIFETIME_SECONDS = 86_400;

export const CSP: Csp = {
  "script-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
};

export const SERVER_FUNCTIONS_PATH = "/_functions";

/** The examples send nothing larger than a title. */
export const MAXIMUM_REQUEST_BODY_BYTES = 16 * 1024;
