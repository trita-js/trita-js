import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import rsc from "@vitejs/plugin-rsc";
import type { Plugin, PluginOption, RunnableDevEnvironment, UserConfig } from "vite";
import { forwardNodeRequestToEntry } from "./forward-node-request.ts";
import { getReactVersionWarning } from "./react-version.ts";
import { isServerEntry } from "./server-entry.ts";
import { createEncryptionKeyExpression } from "./server-functions-encryption-key.ts";

const APP_MODULE_ID = "virtual:trita-js/app";

const frameworkDirectory = path.dirname(fileURLToPath(import.meta.url));
/** The apps in this repository use the TypeScript sources. */
const isBuilt = import.meta.url.endsWith(".js");
const frameworkFile = (sourceName: string) => path.join(frameworkDirectory, isBuilt ? sourceName.replace(/\.tsx?$/, ".js") : sourceName);
/** package.json is next to both src/ and dist/. */
const packageJson = JSON.parse(readFileSync(path.join(frameworkDirectory, "../package.json"), "utf8")) as {
  name: string;
  peerDependencies: { react: string };
};
const PACKAGE_NAME = packageJson.name;
const frameworkClientDirectory = path.join(frameworkDirectory, "client");
const serverEntryPath = frameworkFile("entry.rsc.ts");

const isServerFrameworkFile = (moduleId: string) =>
  moduleId.startsWith(frameworkDirectory + path.sep) &&
  !moduleId.startsWith(frameworkClientDirectory + path.sep);

export interface TritaPluginOptions {
  /**
   * The module that exports the app as its default, for example "src/server.tsx": a Hono app, or an object with
   * fetch(request).
   */
  appModule: string;
  /**
   * The module that starts the production server, for example "src/production-server.ts". The build makes
   * dist/rsc/server.js of it.
   */
  productionServerModule: string;
}

/**
 * plugin-rsc renders server components with the edge build of React, which starts every step with setTimeout(). In Node
 * that waits at least a millisecond; the Node build uses setImmediate().
 */
const withNodeBuildOfReact = (moduleName: string) => moduleName.replace(/(react-server-dom(?:-webpack)?\/server)\.edge$/, "$1.node");

const generateEncryptionKey = () => randomBytes(32).toString("base64");

function frameworkPlugin(options: TritaPluginOptions): Plugin {
  let root = process.cwd();

  const relativeToRoot = (absolutePath: string) => path.relative(root, absolutePath).split(path.sep).join("/");

  return {
    name: "trita",
    enforce: "pre",

    config(userConfig, env): UserConfig {
      root = path.resolve(userConfig.root ?? process.cwd());
      // The same for all environments. TRITA_BUILD_ID can be the git commit, for example.
      const buildId =
        process.env.TRITA_BUILD_ID ??
        (env.command === "build" ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` : "dev");
      // Vite would leave Trita.js in node_modules to Node. But it uses import.meta.env and a virtual module, and the
      // entries and the app must share one request scope.
      const resolve = { noExternal: [PACKAGE_NAME] };
      return {
        define: { __TRITA_BUILD_ID__: JSON.stringify(buildId) },
        environments: {
          ssr: { resolve },
          rsc: {
            resolve,
            // Next to index, the handler for `vite preview`.
            ...(env.command === "build" && {
              build: { rollupOptions: { input: { server: path.resolve(root, options.productionServerModule) } } },
            }),
          },
        },
      };
    },

    // plugin-rsc asks Vite to pre-bundle react-server-dom-webpack, and Vite looks for it from the app. But it is a
    // dependency of Trita.js, so it has to be looked up through this package.
    configEnvironment(_name, environmentConfig) {
      const include = environmentConfig.optimizeDeps?.include;
      if (!include) return;
      environmentConfig.optimizeDeps!.include = [
        ...new Set(
          include
            .map(withNodeBuildOfReact)
            .map((dependency) => (dependency.startsWith("react-server-dom-webpack/") ? `${PACKAGE_NAME} > ${dependency}` : dependency)),
        ),
      ];
    },

    configResolved(config) {
      root = config.root;
      const reactVersionWarning = getReactVersionWarning(root, packageJson.peerDependencies.react);
      if (reactVersionWarning) config.logger.warnOnce(reactVersionWarning);
    },

    // After Vite's own middleware. Imported again on every request, so that a changed server module takes effect.
    configureServer(server) {
      const environment = server.environments.rsc as RunnableDevEnvironment;
      return () => {
        server.middlewares.use(async (request, response, next) => {
          try {
            const resolved = await environment.pluginContainer.resolveId(serverEntryPath);
            if (!resolved) throw new Error(`[trita] ${serverEntryPath} not found.`);
            const entry = ((await environment.runner.import(resolved.id)) as { default: unknown }).default;
            if (!isServerEntry(entry)) throw new Error("[trita] The server entry does not export an app.");
            request.url = request.originalUrl ?? request.url;
            await forwardNodeRequestToEntry(entry, request, response);
          } catch (error) {
            next(error);
          }
        });
      };
    },

    async configurePreviewServer(server) {
      const entryPath = path.join(server.config.environments.rsc!.build.outDir, "index.js");
      const entry = ((await import(/* @vite-ignore */ pathToFileURL(entryPath).href)) as { default: unknown }).default;
      if (!isServerEntry(entry)) throw new Error(`[trita] ${entryPath} does not export an app.`);
      return () => {
        server.middlewares.use(async (request, response, next) => {
          try {
            // Vite compresses this response itself.
            delete request.headers["accept-encoding"];
            request.url = request.originalUrl ?? request.url;
            await forwardNodeRequestToEntry(entry, request, response);
          } catch (error) {
            next(error);
          }
        });
      };
    },

    // plugin-rsc imports every server function dynamically. An app that also imports one itself, for
    // getServerFunctionResult(), would get a warning about that on every build.
    onLog(_level, log) {
      if (log.code === "INEFFECTIVE_DYNAMIC_IMPORT" && log.message.includes("virtual:vite-rsc/server-references")) return false;
    },

    async resolveId(source, importer, resolveOptions) {
      if (source === APP_MODULE_ID) return "\0" + APP_MODULE_ID;
      if (!importer) return null;

      if (this.environment.name === "client") {
        if (source === "trita-js/server" || source.startsWith("trita-js/server/") || source === "trita-js/vite") {
          // The scan for dependencies reads server functions as they are, not yet replaced by calls to the server.
          // An id that stays the same is external there: Vite does not pre-bundle it.
          if ("scan" in resolveOptions && resolveOptions.scan) return source;
          this.error(`"${source}" is server-only and must not be in client code (imported by ${relativeToRoot(importer)}).`);
        }
        const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
        if (resolved && isServerFrameworkFile(resolved.id)) {
          this.error(
            `${relativeToRoot(resolved.id)} is server-only and must not be in client code (imported by ${relativeToRoot(importer)}).`,
          );
        }
        return null; // otherwise resolve normally
      }

      const nodeBuild = withNodeBuildOfReact(source);
      return nodeBuild === source ? null : this.resolve(nodeBuild, importer, { ...resolveOptions, skipSelf: true });
    },

    load(moduleId) {
      if (moduleId === "\0" + APP_MODULE_ID) {
        return `export { default } from ${JSON.stringify(path.resolve(root, options.appModule))};`;
      }

      return null;
    },
  };
}

/** The Vite plugin of Trita.js, on top of @vitejs/plugin-rsc. */
export function trita(options: TritaPluginOptions): PluginOption[] {
  return [
    rsc({
      entries: {
        rsc: serverEntryPath,
        ssr: frameworkFile("entry.ssr.tsx"),
        client: frameworkFile("client/entry.ts"),
      },
      defineEncryptionKey: createEncryptionKeyExpression(generateEncryptionKey()),
      // frameworkPlugin forwards the requests itself.
      serverHandler: false,
    }),
    frameworkPlugin(options),
  ];
}
