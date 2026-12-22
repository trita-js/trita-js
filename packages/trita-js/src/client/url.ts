import { use } from "react";
import { readPageSettings } from "./page-settings.ts";
import { ServerUrlContext } from "./server-url-context.ts";

/**
 * The URL that the page was requested with, without the hash: a browser never sends that. Works in server components,
 * also async ones, and in client components, where it does not follow later changes: useUrl() does. On the server it
 * throws inside cacheResult().
 *
 *   const page = Number(getRequestUrl().searchParams.get("page") ?? 1);
 */
export function getRequestUrl(): URL {
  if (typeof document !== "undefined") return new URL(readPageSettings().url);
  // The ssr environment has its own copy of the modules, so the request scope is not there. The name is not that of a
  // hook, because it works everywhere; use() may also be called conditionally.
  // oxlint-disable-next-line react/rules-of-hooks
  const url = use(ServerUrlContext);
  if (!url) throw new Error("[trita] getRequestUrl(): no URL from the server (only inside renderHtmlResponse()).");
  return new URL(url);
}
