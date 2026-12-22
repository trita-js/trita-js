import { notFound } from "trita-js/server";
import {
  renderHtmlResponse,
  responseForThrownValue,
  runInRequestScope,
  type FetchServerApp,
} from "trita-js/server/fetch";
import { staticMiddleware } from "srvx/static";
import ErrorPage from "./ErrorPage";
import HomePage from "./HomePage";
import NotFoundPage from "./NotFoundPage";

// The JavaScript, CSS and fonts of the build. In dev, Vite serves them.
// The names contain a hash, so a browser may keep them for a year.
const clientAssets = staticMiddleware({
  dir: "./dist/client",
  maxAge: 31_536_000,
  immutable: true,
});

async function route(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname === "/") return renderHtmlResponse(request, <HomePage />);
  notFound();
}

function handle(request: Request): Promise<Response> {
  return runInRequestScope(request, async () => {
    try {
      return await route(request);
    } catch (error) {
      // notFound() gives the 404 page, redirect() its own response,
      // and anything else the 500 page.
      return responseForThrownValue(error, request, {
        notFound: (request) => (
          <NotFoundPage path={new URL(request.url).pathname} />
        ),
        error: () => <ErrorPage />,
      });
    }
  });
}

export default {
  fetch(request) {
    if (new URL(request.url).pathname.startsWith("/assets/")) {
      // A file that does not exist goes on to the app, and gets the 404 page.
      return clientAssets(request, () => handle(request));
    }
    return handle(request);
  },
} satisfies FetchServerApp;
