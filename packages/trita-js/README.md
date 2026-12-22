# Trita.js

Trita.js is a fullstack React framework for Node, on Vite and React 19 Server Components. It stays close to the
platform: a route is a handler that returns a `Response`, every link loads a real page, and caching follows the HTTP
standard. You bring the base for the requests yourself: [Hono](https://hono.dev) or a plain fetch handler.

```tsx
// src/server.tsx: an ordinary Hono app
import { renderHtmlResponse, requestScope } from "trita-js/server/hono";
import { Hono } from "hono";
import HomePage from "./HomePage";

const app = new Hono();
app.use(requestScope());
app.get("/", (c) => renderHtmlResponse(c, <HomePage />));

export default app;
```

```tsx
// src/HomePage.tsx: a server component that fetches its own data
import LikeButton from "./LikeButton"; // a file with "use client"

export default async function HomePage() {
  const { quote } = await getQuote(); // your own function: a fetch, a query
  return (
    <html lang="en">
      <body>
        <blockquote>{quote}</blockquote>
        <LikeButton />
      </body>
    </html>
  );
}
```

- **Server components** that fetch their own data, with streaming. A page is one React tree: the server renders it to
  HTML, and the browser hydrates it.
- **Routes in code**, in your own Hono app or fetch handler. No routing from folders, no hidden configuration.
- **Server functions and forms** that also work without JavaScript.
- **Caching with tags**: data in your app, and pages in a cache in front of it, such as a CDN.
- **A strict Content Security Policy** by hash, without a nonce, so that a page with a policy can still be cached.

What it does not have: navigation in the browser, routing from folders, and sessions. For now it only supports
Node.

## Install

With Hono as the base, on Node 22.18 or later:

```bash
npm install trita-js hono @hono/node-server
npm install --save-exact react@19.3.1 react-dom@19.3.1
npm install --save-dev vite @vitejs/plugin-react typescript @types/node @types/react @types/react-dom
```

```ts
// vite.config.ts
import react from "@vitejs/plugin-react";
import { trita } from "trita-js/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    trita({
      appModule: "src/server.tsx",
      productionServerModule: "src/production-server.ts",
    }),
    react(),
  ],
});
```

[Installation](https://trita-js.dev/hono/installation) goes on from there, also for a plain fetch handler. Complete apps
are in [`examples/`](https://github.com/trita-js/trita-js/tree/main/examples).

| Import | What |
|---|---|
| `trita-js/server` | server code on any base: `redirect`, `notFound`, `memoizePerRequest`, `createCache`, … |
| `trita-js/server/hono` | the connection to Hono: `renderHtmlResponse`, `requestScope`, `errorHandler`, `httpCacheHeaders`, … |
| `trita-js/server/fetch` | the pieces for your own fetch handler: `runInRequestScope`, `renderHtmlResponse`, … |
| `trita-js/client` | for client components: `useUrl`, `parseServerComponent`, `ServerComponentError`, `ServerFunctionError` |
| `trita-js/url` | `getRequestUrl`, for server components and client components |
| `trita-js/vite` | the Vite plugin |

## Status

Trita.js is young: version 0.x, and any 0.x release may change the API. It relies on the bundler API of React Server
Components, for which React promises no semver between minor versions. Therefore it only accepts one minor version of React.

## Documentation

Everything is on [trita-js.dev](https://trita-js.dev). Good places to start:

- [Introduction](https://trita-js.dev/hono)
- [Installation](https://trita-js.dev/hono/installation)
- [Your first app](https://trita-js.dev/hono/first-app)
- [Caching data](https://trita-js.dev/hono/caching-data)
- [API](https://trita-js.dev/hono/api)
- [Limitations and versions](https://trita-js.dev/hono/limitations)

## License

MIT
