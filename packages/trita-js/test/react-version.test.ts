import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLogger, resolveConfig } from "vite";
import { afterEach, expect, test } from "vitest";
import { getReactVersionWarning } from "../src/react-version.ts";
import { trita } from "../src/vite.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true });
});

function createAppWith(versions: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "trita-react-version-"));
  roots.push(root);
  for (const [name, version] of Object.entries(versions)) {
    mkdirSync(path.join(root, "node_modules", name), { recursive: true });
    writeFileSync(path.join(root, "node_modules", name, "package.json"), JSON.stringify({ name, version }));
  }
  return root;
}

test.each(["19.3.1", "19.3.2", "19.3.10", "19.3.2-canary-abc-20270101"])("React %s: no warning", (version) => {
  expect(getReactVersionWarning(createAppWith({ react: version, "react-dom": version }), "~19.3.1")).toBeUndefined();
});

test.each(["19.3.0", "19.2.9", "19.4.0", "18.3.1", "20.3.1", "19.3.1-canary-abc-20260101"])("React %s: a warning with that version", (version) => {
  const warning = getReactVersionWarning(createAppWith({ react: version, "react-dom": version }), "~19.3.1");
  expect(warning).toContain(`this app has react ${version} and react-dom ${version}`);
  expect(warning).toContain("Install react@19.3.1 and react-dom@19.3.1");
});

test("only react-dom is another version: a warning", () => {
  const root = createAppWith({ react: "19.3.1", "react-dom": "19.2.9" });
  expect(getReactVersionWarning(root, "~19.3.1")).toContain("react 19.3.1 and react-dom 19.2.9");
});

test("React is not installed: no warning, the import itself fails", () => {
  expect(getReactVersionWarning(createAppWith({}), "~19.3.1")).toBeUndefined();
});

test.each(["serve", "build"] as const)("the plugin logs it once (%s)", async (command) => {
  const warnings: string[] = [];
  const customLogger = createLogger("warn");
  customLogger.warnOnce = (message) => void warnings.push(message);
  await resolveConfig(
    {
      root: createAppWith({ react: "19.2.9", "react-dom": "19.2.9" }),
      configFile: false,
      customLogger,
      plugins: [trita({ appModule: "src/server.tsx", productionServerModule: "src/production-server.ts" })],
    },
    command,
  );
  expect(warnings.filter((warning) => warning.includes("Trita.js is made for React"))).toHaveLength(1);
});
