import { requireRequestForReading } from "./request-headers.ts";

/**
 * The URL that the page was requested with, without the hash: a browser never sends that. Works in server components,
 * also async ones, and in client components, where it does not follow later changes: useUrl() does. On the server it
 * throws inside cacheResult().
 *
 *   const page = Number(getRequestUrl().searchParams.get("page") ?? 1);
 */
export function getRequestUrl(): URL {
  return new URL(requireRequestForReading("getRequestUrl()").url);
}
