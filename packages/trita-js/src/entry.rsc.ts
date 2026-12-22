import app from "virtual:trita-js/app";
import type { ServerEntry } from "./server-entry.ts";

/** Only for dev and `vite preview`: in production the app starts its own server. */
const entry: ServerEntry = { fetch: (request) => app.fetch(request) };
export default entry;

// The plugin reloads the modules, without restarting the dev server.
if (import.meta.hot) import.meta.hot.accept();
