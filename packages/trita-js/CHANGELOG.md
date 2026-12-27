# Changelog

What changes for an app that uses `trita-js`. Before 1.0, a minor version (0.2.0) may break an app; a patch version
(0.1.1) does not.

## Unreleased

- In dev, a warning when a page calls `reportCachePrivate()` or `reportCacheNoStore()` on a route without `httpCacheHeaders()`: its response then gets no `Cache-Control`.

## 0.1.1

- With Hono, a visitor who leaves before the page arrives no longer counts as an error: it does not go to `console.error()` or your error reporter.
- Server components render with the Node build of React instead of the edge build. A page with `<Suspense>` is complete a few milliseconds sooner.
- The HTML has everything of a client component that builds itself from its `children`, such as the tables of some component libraries. It could stop after the first items, and then the browser rendered the page again.

## 0.1.0

The first version.

- Pages from React Server Components: `renderHtmlResponse()`, with streaming and one React tree per page.
- Two bases: Hono (`trita-js/server/hono`) and a plain fetch handler (`trita-js/server/fetch`).
- `redirect()` and `notFound()`, also in a part that streams, `ResponseSignal` for a response of your own, and error pages.
- `setErrorReporter()`: errors on the server to your own logging.
- Server functions, and forms that also work without JavaScript. `setResponseCookie()` sets a cookie from one.
- `parseServerComponent()` and `useUrl()` for client components, and `getRequestUrl()` for server and client components.
- Caching with tags: `cacheResult()` for data, in memory or in a store of your own that several servers share, and `httpCacheHeaders()` for a cache in front of the app.
- `csp()` and `withCsp()`: a Content Security Policy by hash, with `setCspHeaders` to set the header yourself.
