# Contributing

An idea or a bug: open an issue first, so that we can agree on the approach before you write code. For a bug, a small
app or a failing test helps most. A vulnerability is the exception: [report it privately](SECURITY.md).

## Running it

You need Node 22.18 or later and the pnpm version of `packageManager` in `package.json`. CI tests on Node 22.18, 24 and
26; the containers use 26.

```bash
pnpm install
pnpm --filter docs dev             # the docs, a site built with Trita.js
pnpm --filter hello-hono dev       # the smallest app
pnpm lint                          # the whole repository, with Oxlint
pnpm typecheck                     # every package
pnpm test                          # every package
```

Without Node on your machine, or to see a production build next to the dev servers: [in Docker](#in-docker).

## What a change needs

- **Tests.** `pnpm lint`, `pnpm typecheck` and `pnpm test` pass; the CI runs them for every pull request. Lint finds
  mistakes, not style. If it is wrong about one line, turn the rule off for that line and say why.
- **The same behavior on every base.** A change in an adapter goes into both (Hono and fetch), and
  `packages/trita-js/test/adapters.test.ts` checks it on both.
- **Docs.** A change that an app notices goes into `apps/docs/src/content/` and into
  `packages/trita-js/CHANGELOG.md`.
- **The HTTP standard first.** Trita.js adds no protocol of its own where the platform has one. It helps with the
  response, it does not take it over: what the app sets itself stays.
- **Names that say what something is.** No abbreviations, except the ones everybody knows (`Csp`, `Url`, `ETag`). Everything in the repository is in English.
- **The name is Trita.js in text**, and `trita-js` for the package. In code it is `trita` (`trita()`, `x-trita-build`).

## Order in a file

Define everything above the code that uses it, types too, and also where hoisting would make it work. So the helpers
come first, and what the file is about comes last. The examples in the docs do this too. Only two functions or types
that use each other cannot. `pnpm lint` checks it.

## Comments

A comment says what the code cannot say, usually why something has to be this way. If nobody would make a mistake
without it, leave it out.

Write one for:

- **a reason you cannot see**: "in the same synchronous step: with an `await` in between, requests at the same time would
  all render";
- **behavior of something else that we rely on**: "React writes `</body></html>` in its last flush";
- **the standard**, as a reference: `RFC 9111, 4.4`;
- **what the package exports**: one to three sentences, because an editor shows them to the user.

Do not write one for:

- what the code does: that belongs in the name. If the comment has the better word, move it to the name;
- a list of all behavior: that belongs in the tests and the docs;
- how another file works: that belongs in that file;
- how it used to be, or what we did not choose: that belongs in the commit message;
- a comparison with another tool.

A comment in the code is three lines at most. An internal function has none by default. When you change code, read the
comment above it too.

## Commits and branches

Commits follow [Conventional Commits](https://www.conventionalcommits.org): a type, and what the commit does, in the
imperative and without a period. Branches use the same types, as in
[Conventional Branch](https://conventional-branch.github.io): lowercase, with hyphens.

| Type | For | Commit | Branch |
|---|---|---|---|
| `feat` | something new that an app can use | `feat: let a cache store limit its size` | `feat/cache-store-size` |
| `fix` | something that did not work well for an app | `fix: keep the status of a streamed redirect` | `fix/streamed-redirect` |
| `perf` | the same behavior, but faster or with less memory | `perf: hash inline scripts only once` | `perf/csp-hashes` |
| `docs` | the docs, a README or this file | `docs: explain tags with an example` | `docs/cache-tags` |
| `refactor` | other code, the same behavior | `refactor: split the cache into files` | `refactor/cache-files` |
| `test` | only tests | `test: check a slow cache store` | `test/slow-store` |
| `build` | how the package is built, and dependencies | `build: update React to 19.3.2` | `build/react-19.3.2` |
| `ci` | GitHub Actions | `ci: test on Node 27` | `ci/node-27` |
| `chore` | what fits nowhere else, also a release | `chore: release 0.1.0` | `chore/release-0.1.0` |

- **More than one type?** The most important one counts: a fix with its test and docs is a `fix`.
- **The first line** is 72 characters at most. The body says why, when that is not obvious.
- **A change that breaks an app** gets a `!` (`feat!: rename invalidate() to invalidateTags()`), and a footer that says
  what the app has to change: `BREAKING CHANGE: replace invalidate("a") with invalidateTags(["a"])`.
- **The changelog is written by hand**, for whoever uses the package. It is not made from the commits. A change adds its
  line under `## Unreleased`, and the commit of a release replaces that heading with the version.
- **`main` is the newest version**, and can always be released. A change gets a short branch from `main` and comes back
  through a pull request. In a fork, the name of the branch is up to you.
- **A pull request is squashed** into one commit: its title follows the rules for a commit.
- **A release is a tag**: `v0.1.0`.
- **Publish with `pnpm publish`**, not with npm: npm ignores `publishConfig`, and the package would point to files that are
  not in it. `npm publish` and `npm pack` therefore stop with an error.

### Older versions

Before 1.0, only the newest version gets fixes. From 1.0 on, an older major version that still gets fixes has a branch of
its own, named after that version: `v1`. A fix goes into `main` first, and then to that branch.

## The workspace

```
packages/trita-js/     the framework: TypeScript in src/, the tests in test/
apps/docs/             the docs, on Hono: the pages, and their text in src/content/ (MDX)
examples/hello-hono/   the smallest app
examples/hello-fetch/  the same app on a plain fetch handler
examples/webshop/      a small webshop, on Hono
Dockerfile             one for every app in apps/: --build-arg APP=docs
compose.yaml           everything locally in Docker, behind one port (8000)
Caddyfile              the local names: dev-docs.localhost and the rest
```

- **No build step in this workspace.** The apps here use the TypeScript of the package directly, also in dev:
  pnpm links `trita-js` to `packages/trita-js`, whose `exports` point to `src/`, and Vite treats a linked package as source.
- **The published package is built** (`pnpm --filter trita-js build`, which `pnpm pack` runs too): `tsc -p
  tsconfig.build.json` writes JavaScript and type declarations to `packages/trita-js/dist`, and `publishConfig`
  points the `exports` there. Node refuses to strip the types of a file in `node_modules`, and `trita-js/vite`
  is loaded by Node. The Trita.js plugin makes Vite process Trita.js on the server too (`noExternal`): Trita.js uses
  `import.meta.env` and the build id, and the app and the entries must share one copy of it.
- **The Vite config is loaded by Node itself** (`vite --configLoader native`, planned to become Vite's
  default): Node strips the types (without a flag since 22.18), and every relative import names its file with the extension
  (`./server-entry.ts`), as Node's ESM resolution requires. So `vite.config.ts` and the part of Trita.js that
  `trita-js/vite` loads use only TypeScript that can be stripped: no `enum`, no parameter properties, no JSX.
- **`trita-js/url` without a special rule**: the rsc environment of plugin-rsc sets the condition `react-server`, and
  the `exports` of the package choose based on it. That is plain Node resolution.
- **React and Vite** are peer dependencies of the framework: the app chooses the version, and there is only one
  React. **Hono** is an optional peer dependency: an app on a plain fetch handler does not need it.
- **The production server is the app's own.** In dev, Vite is the server and Trita.js gives it every request
  to the app. In production `dist/rsc/server.js` is the `productionServerModule` of the app
  (`src/production-server.ts`), which starts the server itself: `serve()` from `@hono/node-server` in
  the docs, and `serve()` from srvx in `examples/hello-fetch`. The client assets of
  the build are a route in the app itself, with the static middleware of its base (`serveStatic` in Hono,
  `staticMiddleware` in srvx).
- **React and the RSC packages move together**, through the `catalog` in `pnpm-workspace.yaml`: `react`,
  `react-dom`, `react-server-dom-webpack` and `@vitejs/plugin-rsc` are listed there once with an exact version,
  and in every `package.json` as `"catalog:"`. That way a `pnpm update` cannot lift React to a newer minor while
  the RSC runtime stays behind. That is necessary, because React promises no semver between minor versions for
  the bundler API of Server Components. Upgrading: all four at once in the catalog, the ranges in
  `packages/trita-js/package.json` (`~19.3.1`: an app may have a later patch), the version of React in
  `packages/trita-js/README.md`, `pnpm install`, and test both dev and build.
- **`react-server-dom-webpack`** is a dependency of the framework, not of the app. The plugin therefore has
  Vite pre-bundle it as `trita-js > react-server-dom-webpack/client.browser`.
- **pnpm runs no install scripts** of dependencies, and nothing here needs one. For a package that does, there is
  `allowBuilds` in `pnpm-workspace.yaml`.

## The tests

```bash
pnpm --filter trita-js test          # the framework: units, the two adapters, and an integration test with a real build
pnpm --filter trita-js test:browser  # the framework in a real browser
pnpm --filter docs test              # the docs: build, start, all links and anchors, and the search
```

The browser tests need the Chromium of Playwright. Download it once, and again after an upgrade of Playwright:

```bash
pnpm --filter trita-js exec playwright install --only-shell chromium
```

The tests of the framework are in `packages/trita-js/test/`:

- **`adapters.test.ts`** builds the same app on every base, starts it as a Node server and checks the same things over
  HTTP. A new adapter gets a fixture in `test/adapter-fixtures/` and a line in `ADAPTERS`.
- **`integration.test.ts`** does that for one app with every kind of route. It is the contract with React and
  `@vitejs/plugin-rsc`: run it after every upgrade of the catalog. It starts a new server each time, because the first
  request to a cold server can fail where later ones do not.
- **`browser.browser-test.ts`** opens the app in `test/browser-fixture/` in Chromium: hydration, streaming, a policy that
  the browser enforces, and forms with and without JavaScript. Only for what HTTP cannot show. `pnpm test` skips it.
- **The other files** test one part each, without a build.

Not tested: other browsers, and the dev server. Check those by hand when you change something for them.

The examples have no tests of their own; the CI builds them.

All of this uses `src/`. `pnpm --filter trita-js test:packed` tests the package as it is published: it packs it, installs it
with npm in a copy of both hello examples outside the workspace, checks the types, builds, and requests a page. The CI
runs it too. Run it when you change `exports`, `files`, the dependencies or the build of the package.

## The docs

- **Adding a page**: an `.mdx` in `apps/docs/src/content/` with `export const title` and
  `export const description`, and a line in `navigation.ts` there. A client component in a page is an
  ordinary import.
- **Hono and fetch**: every page has two addresses, `/hono/…` and `/fetch/…`, from one file. Put what is only for one of them in
  `<ForBase base="hono">`: headings, text or code. Link without the base: `[Caching data](/caching-data)`.
- **Commands**: write a bash block with only the npm commands. The build adds pnpm, Yarn and Bun, and fails on a command it
  does not know (`mdx/remark-package-manager-commands.ts`).
- **The tests** (`pnpm --filter docs test`) build the site, start its production server and walk all
  links: a page that does not return 200, a missing title or description, or an anchor that does not exist
  makes them fail. The search, the live examples, the cache headers and the body limit are tested as well.
- **Code examples** are highlighted at build time (Shiki), but not typechecked. Keep every line within 80
  characters, so that nobody has to scroll sideways: a comment that does not fit goes above the line.
- **Search** (`src/lib/search-pages.ts`): at build time, a rehype plugin puts the text per heading as the export
  `searchSections` in every page; `searchPages()` searches through it, on the server. Without JavaScript the
  search box is a GET form to `/hono/search` (or `/fetch/search`); after hydration a client component that fetches `/hono/search/results`
  with `parseServerComponent()`.
- **Live examples** (`src/components/examples/`), on the pages that explain them: a counter, an error boundary,
  two components that share `?color=`, and a form with a server function that also works without JavaScript
  (`/_functions`, and a POST route on `/forms`).
- **For search engines**: `robots.txt`, `sitemap.xml`, a canonical, Open Graph, and the name of the site as
  structured data on the start page. Absolute URLs get the
  origin from `PUBLIC_URL`; without that variable, the one of the request. For a page that is nearly the same for Hono and
  fetch, set `isNearlySamePerBase` in `navigation.ts`: search engines then only get the one for Hono.
- **For a shared cache** in front of the site: it may keep a page for a day (`PAGE_LIFETIME_SECONDS`). Empty it with every new
  version of the site.

## In Docker

One `compose.yaml` in the root starts everything, behind one port:

```bash
docker compose up -d                          # install once, the dev servers, the production builds, the proxy
docker compose logs -f dev-docs               # follow the output of one service
docker compose up -d --build docs             # a production build again, after a change
```

| Address | What |
|---|---|
| `http://dev-docs.localhost:8000` | the docs: the Vite dev server of `apps/docs` |
| `http://docs.localhost:8000` | the production build of `apps/docs`: `node dist/rsc/server.js`, without Vite |
| `http://dev-hello-hono.localhost:8000` | the example `examples/hello-hono` in dev |
| `http://dev-hello-fetch.localhost:8000` | the example `examples/hello-fetch` in dev |
| `http://dev-webshop.localhost:8000` | the example `examples/webshop` in dev |

- **One port, a name per service.** A name that ends in `.localhost` points to your own machine in every
  browser, without `/etc/hosts`. Caddy (the service `local-domains`, configured in `Caddyfile`) sends each
  name to the service with the same name; the apps themselves publish no port. Port 80 stays free on
  purpose: other projects often have a proxy of their own there.
- **`dev-` in front of the name** is a dev server with Vite and hot reload. Without it, it is the production
  build (the `prod` stage of the `Dockerfile`): what runs in production, with its cache headers and without
  Vite. A new app is two services in `compose.yaml` and two blocks in `Caddyfile`.
- **Hot reload works through the proxy**: Vite's websocket goes along over the same port.
- **Every dev service runs the `base` stage** of the `Dockerfile`: Node and pnpm, nothing more.
- **The whole workspace** is in every dev container (`.` on `/app`): the lockfile is in the root and the
  apps need `packages/trita-js`. A change there therefore reloads as well.
- **One `node_modules`, in the working directory**, for your Mac and the containers: that way your editor finds
  the dependencies. A few packages have a binary per platform (rolldown, lightningcss, Tailwind,
  TypeScript); `supportedArchitectures` in `pnpm-workspace.yaml` installs them for macOS and for Linux with musl
  (Alpine). The pnpm store sits next to it in `.pnpm-store` (in `.gitignore`). Because it is shared, the
  service `install` installs the whole workspace once, and the dev servers only start when it is done:
  several installs at the same time in one `node_modules` get in each other's way. The production images
  install separately, in the image itself.

One `Dockerfile` in the root builds every app; `APP` says which. Without compose, from the root:

```bash
docker build --build-arg APP=docs --target prod -t trita-js-docs .
```

The `prod` stage gets a separate directory from `pnpm deploy --prod` with the app and its runtime dependencies
(including `trita-js`), plus `dist`. What does not go into the
context is in `.dockerignore`.
