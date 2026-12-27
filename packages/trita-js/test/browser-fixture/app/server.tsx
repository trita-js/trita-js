import { serveStatic } from "@hono/node-server/serve-static";
import { getRequestCookie } from "trita-js/server";
import { csp, renderHtmlResponse, renderServerComponentResponse, requestScope, runServerFunctionFromForm, serverFunctions } from "trita-js/server/hono";
import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { Suspense, type ReactNode } from "react";
import FormWithClientAction from "../../adapter-fixtures/shared/FormWithClientAction.tsx";
import Counter from "../../fixture/app/Counter.tsx";
import { ServerLabel } from "../../fixture/app/ServerLabel.tsx";
import { signUp } from "../../fixture/app/sign-up.ts";
import SignUpForm from "../../fixture/app/SignUpForm.tsx";
import NoteForm from "./NoteForm.tsx";
import { addNote, getNotes, goToThanks } from "./notes.ts";

/** The pages for test/browser.browser-test.ts: only what needs a real browser to check. */

function Document({ title, children }: { title: string; children: ReactNode }) {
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

let finishSlowPart = () => {};
const slowPart = new Promise<void>((resolve) => (finishSlowPart = resolve));

async function SlowPart() {
  await slowPart;
  return <Counter start={100} />;
}

const NotesPage = async () => (
  <Document title="Notes">
    <NoteForm action={addNote} />
    {/* Higher than the window: the browser has to scroll to the anchor. */}
    <div style={{ height: 3000 }} />
    <p id="newest">Newest: {(await getNotes()).at(-1) ?? "none"}</p>
  </Document>
);

const app = new Hono();

app.use("/assets/*", serveStatic({ root: "./dist/client" }));
app.use(csrf());
app.use(requestScope());
app.use(serverFunctions({ path: "/_functions" }));

app.use("/with-policy", csp({ policy: { "default-src": ["'none'"], "script-src": ["'self'"], "connect-src": ["'self'"] } }));
app.get("/with-policy", (c) =>
  renderHtmlResponse(
    c,
    <Document title="With a policy">
      <Counter start={3} />
      <FormWithClientAction />
    </Document>,
  ),
);
app.get("/part", (c) => renderServerComponentResponse(c, <ServerLabel text={`Part ${c.req.query("n")}`} />));

app.get("/streams", (c) =>
  renderHtmlResponse(
    c,
    <Document title="Streams">
      <Counter start={3} />
      <Suspense fallback={<p>Loading…</p>}>
        <SlowPart />
      </Suspense>
    </Document>,
  ),
);
app.get("/finish-slow-part", (c) => {
  finishSlowPart();
  return c.body(null, 204);
});

const signUpPage = (c: Context) =>
  renderHtmlResponse(
    c,
    <Document title="Sign up">
      <SignUpForm action={signUp} />
    </Document>,
  );
app.get("/sign-up", signUpPage);
app.post("/sign-up", runServerFunctionFromForm(), signUpPage);

const notesPage = (c: Context) => renderHtmlResponse(c, <NotesPage />);
app.get("/notes", notesPage);
app.post("/notes", runServerFunctionFromForm(), notesPage);

app.get("/to-thanks", (c) =>
  renderHtmlResponse(
    c,
    <Document title="To thanks">
      <NoteForm action={goToThanks} />
    </Document>,
  ),
);
app.get("/thanks", (c) =>
  renderHtmlResponse(
    c,
    <Document title="Thanks">
      <p>Cookie: {getRequestCookie("thanks") ?? "none"}</p>
    </Document>,
  ),
);

export default app;
