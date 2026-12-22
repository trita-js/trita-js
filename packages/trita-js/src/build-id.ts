/**
 * The id of this build: new on every `vite build` unless TRITA_BUILD_ID is set, "dev" in development, and "no-build"
 * in a unit test without the Vite plugin.
 */
export const buildId: string = typeof __TRITA_BUILD_ID__ === "string" ? __TRITA_BUILD_ID__ : "no-build";
