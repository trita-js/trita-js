/** What the app exports as its default: a Hono app, or an object of your own. */
export interface FetchServerApp {
  fetch: (request: Request) => Response | Promise<Response>;
}

/** What the dev server and `vite preview` call (entry.rsc.ts). */
export interface ServerEntry {
  fetch: (request: Request) => Response | Promise<Response>;
}

export const isServerEntry = (value: unknown): value is ServerEntry =>
  typeof value === "object" && value !== null && typeof (value as Partial<ServerEntry>).fetch === "function";
