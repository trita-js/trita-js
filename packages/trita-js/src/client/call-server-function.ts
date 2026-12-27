/// <reference path="../env.d.ts" />
import {
  createFromFetch,
  createTemporaryReferenceSet,
  encodeReply,
  setServerCallback,
} from "@vitejs/plugin-rsc/browser";
import { ServerFunctionError } from "./server-function-error.ts";
import {
  BUILD_ID_HEADER,
  SERVER_FUNCTION_ID_HEADER,
  SERVER_FUNCTION_REDIRECT_HEADER,
} from "./shared-with-server.ts";
import { readPageSettings } from "./page-settings.ts";
import { readRedirectTarget } from "./redirect-target.ts";

type Outcome = { returnValue: unknown } | { redirectTarget: URL };

let previousCall: Promise<unknown> = Promise.resolve();

/**
 * One at a time for the whole page. Two calls at once would both read the same cookies or data, and the last one
 * would undo what the other changed. React only does this within one useActionState().
 */
function sendInTurn(send: () => Promise<Outcome>): Promise<Outcome> {
  const call = previousCall.then(send);
  previousCall = call.catch(() => {});
  return call;
}

const findServerFunctionsPath = (): string | null => readPageSettings().serverFunctionsPath ?? null;

async function sendCall(
  serverFunctionsPath: string,
  serverFunctionId: string,
  body: Awaited<ReturnType<typeof encodeReply>>,
  temporaryReferences: ReturnType<typeof createTemporaryReferenceSet>,
): Promise<Outcome> {
  let response: Response;
  try {
    response = await fetch(serverFunctionsPath, {
      method: "POST",
      body,
      headers: { [SERVER_FUNCTION_ID_HEADER]: serverFunctionId, [BUILD_ID_HEADER]: __TRITA_BUILD_ID__ },
    });
  } catch (error) {
    throw new ServerFunctionError(serverFunctionId, `no response (${String(error)})`, 0);
  }

  const redirectLocation = response.headers.get(SERVER_FUNCTION_REDIRECT_HEADER);
  if (redirectLocation) {
    const target = readRedirectTarget(redirectLocation, document.baseURI);
    if (!target) throw new ServerFunctionError(serverFunctionId, `redirect to a URL that is not http(s): ${redirectLocation}`, response.status);
    return { redirectTarget: target };
  }

  const responseBuildId = response.headers.get(BUILD_ID_HEADER);
  if (response.status === 409 && responseBuildId && responseBuildId !== __TRITA_BUILD_ID__) {
    throw new ServerFunctionError(
      serverFunctionId,
      `different build (${responseBuildId}, this page: ${__TRITA_BUILD_ID__})`,
      409,
      true,
    );
  }
  if (!response.ok) throw new ServerFunctionError(serverFunctionId, `status ${response.status}`, response.status);
  return { returnValue: await createFromFetch(Promise.resolve(response), { temporaryReferences }) };
}

/**
 * Never resolves, so that the action stays pending until the next page is there. Back from the bfcache it would still
 * be pending, so then the page reloads.
 */
function navigateAway(target: URL): Promise<never> {
  addEventListener("pageshow", (event) => {
    if (event.persisted) window.location.reload();
  });
  const removeHash = (url: string) => url.split("#")[0];
  const isAnchorOfThisPage = target.href.includes("#") && removeHash(target.href) === removeHash(window.location.href);
  window.location.assign(target);
  // For the browser that is no new page. Without JavaScript the form does load it again, with the new data.
  // Two frames later the browser has scrolled to the anchor. Before that, reload() goes back to the old position.
  if (isAnchorOfThisPage) requestAnimationFrame(() => requestAnimationFrame(() => window.location.reload()));
  return new Promise<never>(() => {});
}

async function callServerFunction(serverFunctionId: string, args: unknown[]): Promise<unknown> {
  const serverFunctionsPath = findServerFunctionsPath();
  if (!serverFunctionsPath) {
    throw new ServerFunctionError(
      serverFunctionId,
      "server functions are off: the server does not use app.use(serverFunctions({ path }))",
      0,
    );
  }
  const temporaryReferences = createTemporaryReferenceSet();
  // Now, and not in its turn: the caller may change an argument while it waits.
  const encodedArguments = encodeReply(args, { temporaryReferences });
  encodedArguments.catch(() => {}); // sendCall() handles it, but maybe much later
  const outcome = await sendInTurn(async () => sendCall(serverFunctionsPath, serverFunctionId, await encodedArguments, temporaryReferences));
  // Outside its turn: it never resolves, and the page can stay (a download).
  return "redirectTarget" in outcome ? navigateAway(outcome.redirectTarget) : outcome.returnValue;
}

setServerCallback(callServerFunction);
