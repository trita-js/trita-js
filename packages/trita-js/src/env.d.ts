/// <reference types="@vitejs/plugin-rsc/types" />
/// <reference types="vite/client" />

/** Filled in by the Vite plugin. */
declare const __TRITA_BUILD_ID__: string;

declare module "virtual:trita-js/app" {
  const app: import("./server-entry.ts").FetchServerApp;
  export default app;
}

declare module "react-dom/server.node" {
  export * from "react-dom/server";
}
