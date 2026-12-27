// Installs the package as it is published in a copy of each hello example, outside the workspace, and requests a page.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const packageDirectory = path.join(import.meta.dirname, "..");
const workspaceDirectory = path.join(packageDirectory, "../..");

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2));

/** The output only when it fails: the examples run at the same time. */
async function run(directory, command, ...args) {
  try {
    await promisify(execFile)(command, args, { cwd: directory, maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    throw new Error(`${command} ${args.join(" ")} failed in ${directory}:\n${error.stdout}${error.stderr}`, { cause: error });
  }
}

const filesInExports = (target) => (typeof target === "string" ? [target] : Object.values(target).flatMap(filesInExports));

/** Resolves with the address that the server writes to its log. */
function waitForAddress(server) {
  return new Promise((resolve, reject) => {
    let log = "";
    const timeout = setTimeout(() => reject(new Error(`The server gave no address within 20 seconds:\n${log}`)), 20_000);
    const readLog = (chunk) => {
      log += chunk;
      const port = /http:\/\/\S+?:(\d+)/.exec(log)?.[1];
      if (!port) return;
      clearTimeout(timeout);
      resolve(`http://localhost:${port}`);
    };
    server.stdout.on("data", readLog);
    server.stderr.on("data", readLog);
    server.once("close", (code) => {
      clearTimeout(timeout);
      reject(new Error(`The server stopped with code ${code}:\n${log}`));
    });
  });
}

async function checkPages(appDirectory) {
  const server = spawn(process.execPath, ["dist/rsc/server.js"], {
    cwd: appDirectory,
    env: { ...process.env, NODE_ENV: "production", PORT: "0" },
  });
  try {
    const address = await waitForAddress(server);
    const page = await fetch(address);
    const html = await page.text();
    assert.equal(page.status, 200, html);
    assert.match(html, /Simplicity is the ultimate sophistication/);

    const scriptPath = /\/assets\/[^"']+\.js/.exec(html)?.[0];
    assert.ok(scriptPath, `No client script in the page:\n${html}`);
    const script = await fetch(address + scriptPath);
    assert.equal(script.status, 200, scriptPath);
    assert.match(script.headers.get("content-type") ?? "", /javascript/);

    assert.equal((await fetch(`${address}/does-not-exist`)).status, 404);
  } finally {
    server.kill();
  }
}

async function checkExample(name, tarball, testDirectory) {
  const exampleDirectory = path.join(workspaceDirectory, "examples", name);
  const appDirectory = path.join(testDirectory, name);
  for (const entry of ["src", "vite.config.ts"]) {
    cpSync(path.join(exampleDirectory, entry), path.join(appDirectory, entry), { recursive: true });
  }

  const manifest = readJson(path.join(exampleDirectory, "package.json"));
  const { peerDependencies } = readJson(path.join(packageDirectory, "package.json"));
  for (const [dependency, version] of Object.entries(manifest.dependencies)) {
    if (version === "catalog:") manifest.dependencies[dependency] = peerDependencies[dependency];
  }
  manifest.dependencies["trita-js"] = `file:${tarball}`;
  writeJson(path.join(appDirectory, "package.json"), manifest);

  const { compilerOptions } = readJson(path.join(workspaceDirectory, "tsconfig.base.json"));
  const { extends: _, ...tsconfig } = readJson(path.join(exampleDirectory, "tsconfig.json"));
  // skipLibCheck would hide an error in the type declarations of the package.
  tsconfig.compilerOptions = { ...compilerOptions, ...tsconfig.compilerOptions, skipLibCheck: false };
  writeJson(path.join(appDirectory, "tsconfig.json"), tsconfig);

  await run(appDirectory, "npm", "install", "--no-audit", "--no-fund");
  const installedDirectory = path.join(appDirectory, "node_modules/trita-js");
  const missingFiles = filesInExports(readJson(path.join(installedDirectory, "package.json")).exports).filter(
    (file) => !existsSync(path.join(installedDirectory, file)),
  );
  assert.deepEqual(missingFiles, [], "exports points to files that are not in the package");
  await run(appDirectory, "npm", "run", "typecheck");
  await run(appDirectory, "npm", "run", "build");
  await checkPages(appDirectory);
  console.log(`${name}: works with the packed package`);
}

const testDirectory = mkdtempSync(path.join(tmpdir(), "trita-js-packed-"));
try {
  await run(packageDirectory, "pnpm", "pack", "--pack-destination", testDirectory);
  const tarball = path.join(testDirectory, readdirSync(testDirectory).find((file) => file.endsWith(".tgz")));
  // Not Promise.all(): the directory may only be removed when both have stopped.
  const results = await Promise.allSettled(["hello-hono", "hello-fetch"].map((name) => checkExample(name, tarball, testDirectory)));
  for (const result of results) {
    if (result.status === "fulfilled") continue;
    console.error(result.reason);
    process.exitCode = 1;
  }
} finally {
  rmSync(testDirectory, { recursive: true, force: true });
}
