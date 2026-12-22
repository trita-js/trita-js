# hello-fetch

The smallest Trita.js app on a plain fetch handler: one page that fetches data, with a client component in it. The guide
[Installation](../../apps/docs/src/content/getting-started/installation.mdx) builds one step by step.

```bash
pnpm install
pnpm --filter hello-fetch dev       # open the URL that Vite shows
pnpm --filter hello-fetch build
pnpm --filter hello-fetch start     # the production build, on port 3000
```

| File | What it is |
|---|---|
| `vite.config.ts` | the Trita.js plugin, with the app and the production server |
| `src/server.tsx` | the fetch handler: the client assets, the request scope, one route, the 404 and error pages |
| `src/production-server.ts` | starts the server in production, with srvx |
| `src/Document.tsx` | the `<html>` around every page |
| `src/HomePage.tsx` | a server component that fetches its own data |
| `src/LikeButton.tsx` | a client component |
| `src/NotFoundPage.tsx` | the 404 page |

The same app on Hono is in [`hello-hono`](../hello-hono). Only `src/server.tsx`, `src/production-server.ts` and the
dependencies differ.
