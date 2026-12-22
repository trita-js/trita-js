import { use, useMemo, useSyncExternalStore } from "react";
import { ServerUrlContext } from "./server-url-context.ts";

let areHistoryMethodsWrapped = false;
const LOCATION_CHANGE_EVENT = "trita:locationchange";

function wrapHistoryMethods() {
  if (areHistoryMethodsWrapped) return;
  areHistoryMethodsWrapped = true;
  for (const methodName of ["pushState", "replaceState"] as const) {
    const originalMethod = history[methodName];
    history[methodName] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = originalMethod.apply(this, args);
      window.dispatchEvent(new Event(LOCATION_CHANGE_EVENT));
      return result;
    };
  }
}

/**
 * currententrychange covers every navigation. Without it pushState and replaceState are wrapped, because they send no
 * event.
 */
function subscribeToNavigation(onChange: () => void): () => void {
  const navigation = (globalThis as { navigation?: EventTarget }).navigation;
  if (navigation) {
    navigation.addEventListener("currententrychange", onChange);
    return () => navigation.removeEventListener("currententrychange", onChange);
  }
  wrapHistoryMethods();
  const eventNames = ["popstate", "hashchange", LOCATION_CHANGE_EVENT];
  for (const eventName of eventNames) window.addEventListener(eventName, onChange);
  return () => {
    for (const eventName of eventNames) window.removeEventListener(eventName, onChange);
  };
}

const getCurrentHref = () => location.href;

/**
 * The URL of the page, which follows every navigation within the document. Only for client components: getRequestUrl()
 * works everywhere. During hydration it is the URL that the server saw, so that the HTML is the same. Do not change the
 * object: make a copy.
 *
 *   const url = useUrl();
 *   url.searchParams.get("filter");
 */
export function useUrl(): URL {
  const server = use(ServerUrlContext);
  const href = useSyncExternalStore(subscribeToNavigation, getCurrentHref, () => {
    if (server) return server;
    if (typeof document !== "undefined") return getCurrentHref(); // outside the page root: no server URL known
    throw new Error("[trita] useUrl(): no URL from the server (only inside renderHtmlResponse()).");
  });
  return useMemo(() => new URL(href), [href]);
}
