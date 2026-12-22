# webshop

A small shop for hikers, on Hono: a list with a filter, product pages, a cart, and a page to change the prices. It has
no database, so there is nothing to set up. A restart brings the old prices back.

```bash
pnpm install
pnpm --filter webshop dev       # open the URL that Vite shows
pnpm --filter webshop build
pnpm --filter webshop start     # the production build, on port 3000
```

The routes are in `src/server.tsx`: a file in `src/pages/` is an ordinary component, and becomes no route by itself. The
components are in `src/components/`, and the data and the server functions in `src/lib/`.

| What you see | How it works | Where |
|---|---|---|
| The filter on the start page | a plain link; the page reads the URL with `getRequestUrl()` | `src/pages/HomePage.tsx` |
| Products that load fast | `cacheResult()` keeps the data for five minutes | `src/lib/products.ts` |
| A new price in the shop right away | `invalidateTags()` after saving | `src/lib/products.ts` |
| Pages that a CDN may keep | `httpCacheHeaders()` works out the headers from the data | `src/server.tsx` |
| The number next to Cart | a client component that reads a cookie with only the count, so that the page stays the same for everyone; the cart itself is in an `httpOnly` cookie | `src/components/CartLink.tsx` |
| Adding to the cart | a server function that sets a cookie with `setResponseCookie()` and returns a message, or an error | `src/lib/cart.functions.ts` |
| A message or a new page | the start page stays and shows what `addToCart()` returns; the cart has to change, so `changeQuantity()` redirects | `src/lib/cart.functions.ts` |
| Suggestions that arrive later | `<Suspense>` on a page that is personal, and therefore streams | `src/pages/CartPage.tsx` |
| Forms without JavaScript | a POST route for each page with a form | `src/server.tsx` |

## Before you use this for a real shop

- **The page with prices is open to everyone.** Check who calls in `setPrice()` itself, and not only on the page: anyone
  can call a server function.
- **Send the cookies only over https**: add `secure: true` in `saveCart()`. It is not there because not every browser
  accepts such a cookie on `http://localhost`.
- **The cache is in the memory of one server.** With more servers, they need
  [a store that they share](../../apps/docs/src/content/guides/shared-cache-store.mdx).
- **A CDN in front keeps the old price** for up to five minutes. To avoid that,
  [purge it by tag](../../apps/docs/src/content/guides/caching-pages.mdx#purge-by-tag).
