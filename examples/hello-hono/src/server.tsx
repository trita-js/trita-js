import { serveStatic } from "@hono/node-server/serve-static";
import {
  errorHandler,
  notFoundHandler,
  renderHtmlResponse,
  requestScope,
} from "trita-js/server/hono";
import { Hono } from "hono";
import ErrorPage from "./ErrorPage";
import HomePage from "./HomePage";
import NotFoundPage from "./NotFoundPage";

const app = new Hono();

// The JavaScript, CSS and fonts of the build. In dev, Vite serves them.
// The names contain a hash, so a browser may keep them for a year.
app.use(
  "/assets/*",
  serveStatic({
    root: "./dist/client",
    onFound: (_path, c) =>
      c.header("Cache-Control", "public, max-age=31536000, immutable"),
  }),
);
app.use(requestScope());
app.get("/", (c) => renderHtmlResponse(c, <HomePage />));

app.notFound(notFoundHandler((c) => <NotFoundPage path={c.req.path} />));
app.onError(
  errorHandler({
    notFound: (c) => <NotFoundPage path={c.req.path} />,
    error: () => <ErrorPage />,
  }),
);

export default app;
