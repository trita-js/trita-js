# Changelog

What changes for an app that uses `trita-js`. Before 1.0, a minor version (0.2.0) may break an app; a patch version
(0.1.1) does not.

## Unreleased

- A `redirect()` in a server function to the current address with a `#…` ends at that anchor. In 0.1.2 the page loaded again, but stayed where the visitor was.

## 0.1.2

- In dev, a warning when a page calls `reportCachePrivate()` or `reportCacheNoStore()` on a route without `httpCacheHeaders()`: its response then gets no `Cache-Control`.
- A `redirect()` in a server function to the current address with a `#…` loads the page again. The form stayed pending forever, and showed the old data.
- A page no longer waits forever, or arrives without content, when React gives up on it, such as for a thrown value that cannot be read. The visitor gets the error page, or the response is cut off if it had started already.
- In dev, no more warning that `setCspHeaders` blocks something that the policy allows with a wildcard, or with a host without `https://`.
- In dev, the old cache after an edit of the file with `createCache()` goes away with the next garbage collection. Until a restart, every page also asked its store for the time.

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
