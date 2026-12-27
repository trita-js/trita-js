import { spawn, type ChildProcess } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { createBuilder } from "vite";
import { trita } from "../src/vite.ts";

/** Builds the app of a fixture, with app/server.tsx and app/production-server.ts. */
export async function buildForProduction(root: string, buildId: string): Promise<void> {
  rmSync(path.join(root, "dist"), { recursive: true, force: true });
  // Like `vite build`: NODE_ENV production (Vitest sets "test", and then JSX becomes development JSX).
  const environment = { NODE_ENV: process.env.NODE_ENV, TRITA_BUILD_ID: process.env.TRITA_BUILD_ID };
  process.env.NODE_ENV = "production";
  process.env.TRITA_BUILD_ID = buildId;
  try {
    const builder = await createBuilder({
      root,
      mode: "production",
      configFile: false,
      logLevel: "error",
      plugins: [trita({ appModule: "app/server.tsx", productionServerModule: "app/production-server.ts" })],
    });
    await builder.buildApp();
  } finally {
    for (const [key, value] of Object.entries(environment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** Starts dist/rsc/server.js on a free port; returns the base URL, the process and what it logged so far. */
export async function startServer(root: string): Promise<{ url: string; child: ChildProcess; log: () => string }> {
  // Without TEST (Vitest sets it) and CI (GitHub Actions does): otherwise srvx (the fetch fixture) prints no address, and
  // does not shut down gracefully.
  const { TEST: _test, CI: _ci, ...environment } = process.env;
  const child = spawn(process.execPath, [path.join(root, "dist/rsc/server.js")], {
    cwd: root, // the app serves its assets from ./dist/client, relative to where it starts
    env: { ...environment, PORT: "0", NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stderr!.on("data", (chunk) => (output += chunk));
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 15_000);
    child.stdout!.on("data", (chunk) => {
      output += chunk;
      const port = /http:\/\/localhost:(\d+)/.exec(output)?.[1];
      if (port) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${port}`);
      }
    });
    child.on("close", (code) => reject(new Error(`server stopped (${code}):\n${output}`)));
  });
  return { url, child, log: () => output };
}
