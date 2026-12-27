import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createBuilder, createLogger, createServer } from "vite";
import { afterAll, describe, expect, test } from "vitest";
import { trita } from "../src/vite.ts";
import { createEncryptionKeyExpression } from "../src/server-functions-encryption-key.ts";

describe("createEncryptionKeyExpression: the key for inline server functions", () => {
  const symbol = Symbol.for("trita.serverFunctionsEncryptionKey");
  // The expression is code: this is what the build does with it.
  // oxlint-disable-next-line typescript/no-implied-eval
  const evaluate = (expression: string) => new Function(`return ${expression}`)() as string;

  test("the key from serverFunctions({ encryptionKey }), otherwise the one from the build", () => {
    const expression = createEncryptionKeyExpression("key-of-the-build");
    expect(evaluate(expression)).toBe("key-of-the-build");
    (globalThis as Record<symbol, string>)[symbol] = "own-key";
    try {
      expect(evaluate(expression)).toBe("own-key");
    } finally {
      delete (globalThis as Record<symbol, string>)[symbol];
    }
  });
});

const root = fileURLToPath(new URL("./server-only-fixture", import.meta.url));
afterAll(() => rmSync(`${root}/dist`, { recursive: true, force: true }));

describe("server code that a client component imports", () => {
  const buildWith = async (importedModule: string) => {
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: "silent",
      resolve: { alias: { "code-under-test": importedModule } },
      plugins: [trita({ appModule: "app/server.tsx", productionServerModule: "app/production-server.ts" })],
    });
    await builder.buildApp();
  };

  test("trita-js/server: the build fails, and says which file imports it", async () => {
    await expect(buildWith("trita-js/server")).rejects.toThrow('"trita-js/server" is server-only and must not be in client code (imported by app/Button.tsx)');
  });

  test('import "server-only": the build fails, and says which file imports it', async () => {
    await expect(buildWith("server-only")).rejects.toThrow(/server-only[^]*app\/Button\.tsx/);
  });

  test("any other file: the build succeeds", async () => {
    await expect(buildWith(`${root}/app/text.ts`)).resolves.toBeUndefined();
  });
});

test("the dev server renders server components with the Node build of React, and prepares it at the start", async () => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: "silent",
    server: { middlewareMode: true, ws: false, watch: null },
    plugins: [trita({ appModule: "app/server.tsx", productionServerModule: "app/production-server.ts" })],
  });
  try {
    const { rsc } = server.environments;
    const resolved = await rsc!.pluginContainer.resolveId("@vitejs/plugin-rsc/vendor/react-server-dom/server.edge", `${root}/app/server.tsx`);
    expect(resolved?.id).toContain("react-server-dom-webpack_server__node.js");
    expect(rsc!.config.optimizeDeps.include).toContain("trita-js > react-server-dom-webpack/server.node");
  } finally {
    await server.close();
  }
});

describe("the scan for dependencies of the dev server", () => {
  test("reads a client component that imports a server function, and the check still works after it", async () => {
    const errors: string[] = [];
    const server = await createServer({
      root,
      configFile: false,
      customLogger: { ...createLogger("silent"), error: (message) => errors.push(message) },
      resolve: { alias: { "code-under-test": `${root}/app/greet.ts` } },
      server: { middlewareMode: true, ws: false, watch: null },
      environments: { client: { optimizeDeps: { entries: ["app/Button.tsx"], force: true } } },
      plugins: [trita({ appModule: "app/server.tsx", productionServerModule: "app/production-server.ts" })],
    });
    try {
      const { client } = server.environments;
      await client.depsOptimizer!.init();
      await client.depsOptimizer!.scanProcessing;
      expect(errors).toEqual([]);
      expect(Object.keys(client.depsOptimizer!.metadata.discovered)).not.toContain("trita-js/server");
      await expect(client.pluginContainer.resolveId("trita-js/server", `${root}/app/Button.tsx`)).rejects.toThrow("is server-only");
    } finally {
      await server.close();
    }
  });
});
