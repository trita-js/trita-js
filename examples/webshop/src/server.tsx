import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { getServerFunctionResult } from "trita-js/server";
import {
  errorHandler,
  httpCacheHeaders,
  notFoundHandler,
  renderHtmlResponse,
  requestScope,
  runServerFunctionFromForm,
  serverFunctions,
} from "trita-js/server/hono";
import { addToCart } from "@/lib/cart.functions";
import { setPrice } from "@/lib/prices.functions";
import CartPage from "@/pages/CartPage";
import ErrorPage from "@/pages/ErrorPage";
import HomePage from "@/pages/HomePage";
import NotFoundPage from "@/pages/NotFoundPage";
import PricesPage from "@/pages/PricesPage";
import ProductPage from "@/pages/ProductPage";

const app = new Hono();

function clientFiles(cacheControl: string) {
  return serveStatic({
    root: "./dist/client",
    onFound: (_path, c) => c.header("Cache-Control", cacheControl),
  });
}

// The files of the build. In dev, Vite serves them. The names in /assets/
// contain a hash, those in /images/ do not.
app.use("/assets/*", clientFiles("public, max-age=31536000, immutable"));
app.use("/images/*", clientFiles("public, max-age=3600"));

app.use(bodyLimit({ maxSize: 100_000 }));
app.use(requestScope());
app.use(httpCacheHeaders());
app.use(serverFunctions({ path: "/_functions" }));

function showHome(c: Context) {
  const hasError = getServerFunctionResult(addToCart)?.result.error;
  return renderHtmlResponse(c, <HomePage />, hasError ? 422 : 200);
}

function showProduct(c: Context<object, "/products/:id">) {
  const hasError = getServerFunctionResult(addToCart)?.result.error;
  return renderHtmlResponse(
    c,
    <ProductPage id={c.req.param("id")} />,
    hasError ? 422 : 200,
  );
}

function showCart(c: Context) {
  return renderHtmlResponse(c, <CartPage />);
}

function showPrices(c: Context) {
  const hasError = getServerFunctionResult(setPrice)?.result.error;
  return renderHtmlResponse(c, <PricesPage />, hasError ? 422 : 200);
}

app.get("/", showHome);
app.get("/products/:id", showProduct);
app.get("/cart", showCart);
app.get("/admin/prices", showPrices);

// The forms without JavaScript: the browser sends them to the page they are on.
app.post("/", csrf(), runServerFunctionFromForm(), showHome);
app.post("/products/:id", csrf(), runServerFunctionFromForm(), showProduct);
app.post("/cart", csrf(), runServerFunctionFromForm(), showCart);
app.post("/admin/prices", csrf(), runServerFunctionFromForm(), showPrices);

app.notFound(notFoundHandler(() => <NotFoundPage />));
app.onError(
  errorHandler({
    notFound: () => <NotFoundPage />,
    error: () => <ErrorPage />,
  }),
);

export default app;
