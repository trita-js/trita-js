import { serveStatic } from "@hono/node-server/serve-static";
import { getRequestCookie, getRequestHeader, getServerFunctionResult, limitCacheLifetime, notFound, reportCacheNoStore, redirect, cacheControlFromReport, formatCacheControl, type SetCacheHeaders } from "trita-js/server";
import {
  errorHandler,
  httpCacheHeaders,
  notFoundHandler,
  renderHtmlResponse,
  renderServerComponentResponse,
  requestScope,
  runServerFunctionFromForm,
  serverFunctions,
} from "trita-js/server/hono";
import type { Context } from "hono";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { Suspense, type ReactNode } from "react";
import { ServerLabel } from "./ServerLabel.tsx";
import { Badge } from "./Badge.tsx";
import Counter from "./Counter.tsx";
import Adder from "./Adder.tsx";
import Caller from "./Caller.tsx";
import SignUpForm from "./SignUpForm.tsx";
import PlainForm from "./PlainForm.tsx";
import LabeledField from "./LabeledField.tsx";
import Waiting from "./Waiting.tsx";
import Breaks from "./Breaks.tsx";
import { rememberName, signUp, subscribe } from "./sign-up.ts";
import { add, fail, findNothing, goToThanks, makeLabel } from "./functions.ts";

/** The app of the integration test: as small as possible, with every kind of Trita.js route once. */
const app = new Hono();

// The client assets of the build (vite build puts them in dist/client/assets). Their names contain a hash
// of their content, so a browser may keep them for a year. Relative to the folder the server starts in.
app.use(
  "/assets/*",
  serveStatic({
    root: "./dist/client",
    onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
  }),
);
app.use(csrf());
app.use(requestScope());
// Without TRITA_TEST_ENCRYPTION_KEY, encryptionKey is undefined: then the key comes from the build.
app.use(serverFunctions({ path: "/_functions", encryptionKey: process.env.TRITA_TEST_ENCRYPTION_KEY }));

function Doc({ title, children }: { title: string; children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
}

function Part({ n }: { n: number }) {
  return (
    <section>
      <p>Part {n}</p>
      <Badge label="named export" />
      <Counter start={n} />
    </section>
  );
}

async function Missing(): Promise<ReactNode> {
  notFound();
}

app.get("/", (c) => renderHtmlResponse(c, <Doc title="Without client components"><h1>Only HTML</h1></Doc>));
app.get("/client-component", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="With a client component">
      <h1>With a client component</h1>
      <Counter start={3} />
    </Doc>,
  ),
);
// Two client components with useId, deep in the page and after other elements.
app.get("/use-id", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="useId">
      <header>
        <h1>useId</h1>
        <p>Two fields</p>
      </header>
      <main>
        <section>
          <h2>First</h2>
          <LabeledField label="First name" />
        </section>
        <section>
          <h2>Second</h2>
          <LabeledField label="Last name" />
        </section>
      </main>
    </Doc>,
  ),
);
// useId() in a server component: in the page, as children of a client component, and in a fetched part
// (renderServerComponentResponse). Every RSC render counts from 0; the ids must still be unique.
app.get("/use-id-servercomponent", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="useId in server components">
      <ServerLabel text="in the page" />
      <Waiting text={Promise.resolve("done")}>
        <ServerLabel text="as children of a client component" />
      </Waiting>
    </Doc>,
  ),
);
// getRequestCookie(): in a page per visitor, and under a public Cache-Control.
const themePage = () => <Doc title="Theme"><p>Theme {getRequestCookie("theme") ?? "none"}</p></Doc>;
app.get("/theme-per-visitor", (c) => renderHtmlResponse(c, themePage()));
// setCacheHeaders gets the whole report: the page renders completely, also without a Content Security Policy (as
// here, and in every dev server). The part inside <Suspense> prevents caching after the shell is ready.
async function SlowPartPerVisitor() {
  await new Promise((resolve) => setTimeout(resolve, 20));
  reportCacheNoStore();
  return <p>Per visitor</p>;
}
function SharedShellWithPrivatePart() {
  limitCacheLifetime({ maxAgeSeconds: 60 });
  return <Doc title="Shell"><Suspense fallback={<p>One moment</p>}><SlowPartPerVisitor /></Suspense></Doc>;
}
const setSharedCacheHeaders: SetCacheHeaders = (report, { headers }) => headers.set("Cache-Control", formatCacheControl(cacheControlFromReport(report)));
app.get("/cache-headers-see-everything", httpCacheHeaders({ setCacheHeaders: setSharedCacheHeaders }), (c) => renderHtmlResponse(c, <SharedShellWithPrivatePart />));
// The shell makes the page personal (reportCacheNoStore() outside <Suspense>): it streams, and setCacheHeaders gets the
// report of the shell.
function PersonalShellWithSlowPart() {
  reportCacheNoStore();
  return <Doc title="Personal"><Suspense fallback={<p>One moment</p>}><SlowPartPerVisitor /></Suspense></Doc>;
}
app.get("/cache-headers-personal-shell", httpCacheHeaders({ setCacheHeaders: setSharedCacheHeaders }), (c) => renderHtmlResponse(c, <PersonalShellWithSlowPart />));
// The request headers a page or server component read go into Vary; under httpCacheHeaders() only setCacheHeaders decides.
const LanguagePage = () => <Doc title="Language"><p>Language {getRequestHeader("accept-language")}</p></Doc>;
const LanguagePart = () => <p>Language {getRequestHeader("accept-language")}</p>;
app.get("/reads-language", (c) => renderHtmlResponse(c, <LanguagePage />));
app.get("/reads-language-without-vary", httpCacheHeaders({ setCacheHeaders: () => {} }), (c) => renderHtmlResponse(c, <LanguagePage />));
app.get("/reads-language-with-own-vary", (c) => {
  c.header("Vary", "Origin");
  return renderHtmlResponse(c, <LanguagePage />);
});
app.get("/part-reads-language", (c) => renderServerComponentResponse(c, <LanguagePart />));
app.get("/theme-shared", (c) => {
  c.header("Cache-Control", "public, max-age=60");
  c.header("CDN-Cache-Control", "max-age=600");
  return renderHtmlResponse(c, themePage());
});
app.get("/part-with-id", (c) => renderServerComponentResponse(c, <ServerLabel text="fetched" />));
// A client component with a slow <Suspense>: the page after it comes right away, the text later.
app.get("/streams", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Streaming">
      <Waiting text={new Promise((resolve) => setTimeout(() => resolve("Finally done"), 300))} />
      <p>After the client component</p>
    </Doc>,
  ),
);
// notFound() and redirect() inside <Suspense>: the status (200) has already been sent.
async function LaterNotFound(): Promise<ReactNode> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  notFound();
}
async function LaterRedirect({ to }: { to: string }): Promise<ReactNode> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  redirect(to, 303);
}
app.get("/not-found-in-suspense", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Not found later">
      <Suspense fallback={<p>Waiting for the product</p>}>
        <LaterNotFound />
      </Suspense>
    </Doc>,
  ),
);
app.get("/redirect-in-suspense", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Redirect later">
      <Suspense fallback={<p>Waiting for the account</p>}>
        <LaterRedirect to={c.req.query("to") ?? "/thanks?from=stream;part"} />
      </Suspense>
    </Doc>,
  ),
);
// notFound() in a server component that sits as children of a client component, in the shell.
app.get("/not-found-in-children", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Not found in children">
      <Waiting text={Promise.resolve("done")}>
        <Missing />
      </Waiting>
    </Doc>,
  ),
);
app.get("/fails-in-shell", (c) => renderHtmlResponse(c, <Doc title="Fails"><Breaks where="shell" /></Doc>));
app.get("/fails-in-suspense", (c) => renderHtmlResponse(c, <Doc title="Fails later"><Breaks where="suspense" /></Doc>));
app.get("/part", (c) => renderServerComponentResponse(c, <Part n={Number(c.req.query("n") ?? 1)} />));
app.get("/part-missing", (c) => renderServerComponentResponse(c, <Missing />));
// Two cookies of the handler: renderServerComponentResponse() only adds Vary.
app.get("/part-with-cookies", (c) => {
  c.header("Set-Cookie", "first=1", { append: true });
  c.header("Set-Cookie", "second=2", { append: true });
  return renderServerComponentResponse(c, <LanguagePart />);
});

const formPage = (error: string | null) => (
  <Doc title="Form">
    <form method="post" action="/form">
      <input name="name" />
      {error && <p>Error: {error}</p>}
    </form>
  </Doc>
);
app.get("/form", (c) => renderHtmlResponse(c, formPage(null)));
// The way a form without JavaScript comes in: success 303, error 422 with the page.
app.post("/form", async (c) => {
  const name = String((await c.req.formData()).get("name") ?? "");
  if (!name) return renderHtmlResponse(c, formPage("empty"), 422);
  return c.redirect("/thanks", 303);
});

app.get("/functions", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Server functions">
      <Adder add={add} />
    </Doc>,
  ),
);
// An inline server function: a closure that captures name. @vitejs/plugin-rsc encrypts name in the
// payload of the page; the browser sends it back on a call.
function Greeting({ name }: { name: string }) {
  async function greet(greeting: string): Promise<string> {
    "use server";
    return `${greeting} ${name}`;
  }
  return <Caller call={greet} />;
}
app.get("/functions-inline", (c) =>
  renderHtmlResponse(
    c,
    <Doc title="Inline server function">
      <Greeting name="Sanne" />
    </Doc>,
  ),
);

// Forms with a server function without JavaScript: the same page for GET and POST. Two
// forms, each with its own function, and a client component without a form: only the form that was
// submitted uses the formState. The page picks the status per form; the header tells the test
// which function getServerFunctionResult() recognised.
const signUpPage = (c: Context) => {
  const signUpOutcome = getServerFunctionResult(signUp);
  const newsletterOutcome = getServerFunctionResult(subscribe);
  const anyOutcome = getServerFunctionResult();
  c.header("x-test-server-function", signUpOutcome ? "signUp" : newsletterOutcome ? "subscribe" : anyOutcome ? "other" : "none");
  const status = signUpOutcome?.result.error ? 422 : newsletterOutcome?.result.error ? 400 : 200;
  return renderHtmlResponse(
    c,
    <Doc title="Sign up">
      <Counter start={1} />
      <SignUpForm action={signUp} />
      <SignUpForm action={subscribe} />
    </Doc>,
    status,
  );
};
app.get("/sign-up", signUpPage);
app.post("/sign-up", runServerFunctionFromForm(), signUpPage);
// A plain form (React sets $ACTION_ID_<id>). The header says whether getServerFunctionResult(rememberName)
// recognised it, and whether there was a result without an argument (the function returns undefined).
const plainFormPage = (c: Context) => {
  const outcome = getServerFunctionResult(rememberName);
  c.header("x-test-server-function", outcome ? "rememberName" : "none");
  c.header("x-test-has-result", getServerFunctionResult() ? "yes" : "no");
  return renderHtmlResponse(
    c,
    <Doc title="Plain form">
      <PlainForm action={rememberName} />
    </Doc>,
  );
};
app.get("/plain-form", plainFormPage);
app.post("/plain-form", runServerFunctionFromForm(), plainFormPage);

// Passing an ordinary function to getServerFunctionResult() is an error (500), not a silent undefined.
app.get("/result-of-ordinary-function", (c) => c.json(getServerFunctionResult(() => "ordinary") ?? null));

// For the test: the ids the browser would send. In the rsc environment every server function carries $$id.
app.get("/function-ids", (c) =>
  c.json(
    Object.fromEntries(
      Object.entries({ add, goToThanks, findNothing, fail, makeLabel }).map(([name, serverFunction]) => [
        name,
        (serverFunction as { $$id?: string }).$$id,
      ]),
    ),
  ),
);

// Thrown responses and the headers of c: what the app set with setCookie() goes along, like with
// c.redirect() from Hono. The cookie on the redirect itself as well.
app.get("/redirect-with-cookie", (c) => {
  setCookie(c, "session", "from-handler");
  redirect("/thanks", 303, { headers: { "Set-Cookie": "own=from-redirect; Path=/" } });
});
function RedirectInShell(): never {
  redirect("/thanks", 303, { headers: { "Set-Cookie": "own=from-redirect; Path=/" } });
}
// renderHtmlResponse() reads c.res; then the response takes a different path in Hono than without (see the test).
app.get("/redirect-in-page", (c) => {
  setCookie(c, "session", "from-handler");
  return renderHtmlResponse(c, <Doc title="Redirect"><RedirectInShell /></Doc>);
});
app.get("/http-exception-with-cookie", (c) => {
  setCookie(c, "session", "from-handler");
  throw new HTTPException(401, { message: "Login required" });
});

const page = (title: string) => <Doc title={title}><h1>{title}</h1></Doc>;
app.notFound(notFoundHandler(() => page("Not found")));
app.onError(errorHandler({ notFound: () => page("Not found"), error: () => page("Error") }));

export default app;
