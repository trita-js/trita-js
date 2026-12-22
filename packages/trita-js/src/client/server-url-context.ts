import { createContext } from "react";

/** In a file of its own, so that no entry point exports it: an app that set it would break useUrl() and getRequestUrl(). */
export const ServerUrlContext = createContext<string | null>(null);
ServerUrlContext.displayName = "trita.ServerUrlContext"; // name in React DevTools
