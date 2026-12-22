/** trita-js/client in the rsc environment, where React has no createContext(): importing use-url.ts would already fail. */
export { parseServerComponent, ServerComponentError } from "./client/server-component.ts";
export { ServerFunctionError } from "./client/server-function-error.ts";

export function useUrl(): URL {
  throw new Error("[trita] useUrl() only works in a client component. In a server component, use getRequestUrl() from trita-js/url.");
}
