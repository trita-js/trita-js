import {
  createTemporaryReferenceSet,
  decodeAction,
  decodeFormState,
  decodeReply,
  loadServerAction,
  renderToReadableStream,
} from "@vitejs/plugin-rsc/rsc";
import { buildId } from "./build-id.ts";
import {
  SERVER_COMPONENT_CONTENT_TYPE,
  BUILD_ID_HEADER,
  SERVER_FUNCTION_ID_HEADER,
  SERVER_FUNCTION_REDIRECT_HEADER,
} from "./client/shared-with-server.ts";
import { collectRenderErrors, createIdentifierPrefixForRender, registerRenderError } from "./render-to-html.tsx";
import { getCurrentRequestScope } from "./request-scope.ts";
import { appendResponseCookies } from "./response-cookies.ts";
import { SERVER_FUNCTION_CACHE_CONTROL } from "./server-function-cache-control.ts";
import { ENCRYPTION_KEY_SYMBOL_NAME } from "./server-functions-encryption-key.ts";
import { getRedirectLocation, NotFoundSignal, ResponseSignal, withDefaultHeaders } from "./thrown-responses.ts";

export interface ServerFunctionsOptions {
  /** The path of the endpoint, for example "/_functions". */
  path: string;
  /**
   * The key that encrypts what an inline server function takes along from its component: 32 random bytes as base64.
   * Default: a key in the build, which is enough if all servers run the same build.
   *
   *   node -e "console.log(crypto.randomBytes(32).toString('base64'))"
   */
  encryptionKey?: string;
}

/** @vitejs/plugin-rsc asks for an expression, not a value, so that the key does not have to be in the build. */
const ENCRYPTION_KEY_GLOBAL = Symbol.for(ENCRYPTION_KEY_SYMBOL_NAME);

export { SERVER_FUNCTION_CACHE_CONTROL };

/** For an adapter: the endpoint that the browser calls server functions on. */
export interface ServerFunctionsEndpoint {
  readonly path: string;
  /** Call it in every request, before rendering: the page tells the browser the path. */
  announceInCurrentRequest(): void;
  /** Rethrows an error of the function that is not a ResponseSignal or notFound(). */
  respond(request: Request): Promise<Response>;
}

function setEncryptionKey(encryptionKey: string): void {
  if (Buffer.from(encryptionKey, "base64").length !== 32) {
    throw new Error("[trita] serverFunctions({ encryptionKey }): the key must be 32 bytes as base64 (AES-256).");
  }
  const globalScope = globalThis as { [ENCRYPTION_KEY_GLOBAL]?: string };
  const existingKey = globalScope[ENCRYPTION_KEY_GLOBAL];
  if (existingKey !== undefined && existingKey !== encryptionKey) {
    throw new Error("[trita] serverFunctions({ encryptionKey }): a different key has already been set; there can be only one.");
  }
  globalScope[ENCRYPTION_KEY_GLOBAL] = encryptionKey;
}

const endpointHeaders = () => ({ "Cache-Control": SERVER_FUNCTION_CACHE_CONTROL, [BUILD_ID_HEADER]: buildId });

const textResponse = (text: string, status: number, headers: Record<string, string> = {}) =>
  new Response(text, { status, headers: { ...endpointHeaders(), "Content-Type": "text/plain; charset=UTF-8", ...headers } });

/** What @vitejs/plugin-rsc 0.5 says in production, and in dev. */
const UNKNOWN_SERVER_REFERENCE_MESSAGE = /server reference not found|invalid server reference/;

/** An unknown id is a mistake of the caller. A "use server" file that throws while loading is an error of the app. */
async function loadServerFunction(serverFunctionId: string): Promise<((...args: unknown[]) => unknown) | undefined> {
  let serverFunction: unknown;
  try {
    serverFunction = await loadServerAction(serverFunctionId);
  } catch (error) {
    if (error instanceof Error && UNKNOWN_SERVER_REFERENCE_MESSAGE.test(error.message)) return undefined;
    throw error;
  }
  return typeof serverFunction === "function" ? (serverFunction as (...args: unknown[]) => unknown) : undefined;
}

async function runServerFunction(serverFunction: () => unknown): Promise<unknown> {
  const scope = getCurrentRequestScope();
  if (!scope) throw new Error("[trita] A server function only runs inside the request scope.");
  scope.isInServerFunction = true;
  try {
    return await serverFunction();
  } catch (error) {
    if (!(error instanceof ResponseSignal)) scope.responseCookies = undefined;
    throw error;
  } finally {
    scope.isInServerFunction = false;
    // What renders after it must not show data from before the change.
    scope.memoizedResults.clear();
  }
}

/** Awaited completely, so that an error in JSX that the function returns can still get its own status. */
async function renderReturnValue(
  returnValue: unknown,
  temporaryReferences: ReturnType<typeof createTemporaryReferenceSet>,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const errorsByDigest = new Map<string, unknown>();
  const payloadStream = collectRenderErrors(errorsByDigest, () =>
    renderToReadableStream(returnValue, {
      temporaryReferences,
      signal,
      identifierPrefix: createIdentifierPrefixForRender(),
      onError: registerRenderError,
    }),
  );
  const payload = await new Response(payloadStream).arrayBuffer();
  const firstError = errorsByDigest.values().next();
  if (!firstError.done) throw firstError.value;
  return payload;
}

function respondToThrownValue(error: unknown): Response {
  const thrownResponse = error instanceof ResponseSignal ? error.response : undefined;
  const location = thrownResponse && getRedirectLocation(thrownResponse);
  if (location) {
    const headers = new Headers(endpointHeaders());
    for (const [name, value] of thrownResponse.headers) {
      if (name === "location") continue;
      if (name === "set-cookie") headers.append(name, value);
      else headers.set(name, value);
    }
    appendResponseCookies(headers);
    headers.set(SERVER_FUNCTION_REDIRECT_HEADER, location);
    return new Response(null, { status: 204, headers });
  }
  if (thrownResponse) {
    const response = withDefaultHeaders(thrownResponse, endpointHeaders());
    appendResponseCookies(response.headers);
    return response;
  }
  if (error instanceof NotFoundSignal) return textResponse("Not found", 404);
  throw error;
}

/** Undefined for a body that is not what its Content-Type says. */
async function readBody(request: Request): Promise<FormData | string | undefined> {
  const wasAlreadyRead = request.bodyUsed;
  try {
    return (request.headers.get("content-type") ?? "").startsWith("multipart/form-data") ? await request.formData() : await request.text();
  } catch (error) {
    // The Fetch standard: a TypeError for form data that cannot be parsed. Another error is one of the stream, such
    // as a limit on its size.
    if (error instanceof TypeError && !wasAlreadyRead) return undefined;
    throw error;
  }
}

/** Undefined for a body that React cannot read as arguments: a mistake of the caller. */
async function decodeArguments(
  body: FormData | string,
  temporaryReferences: ReturnType<typeof createTemporaryReferenceSet>,
): Promise<unknown[] | undefined> {
  try {
    const args: unknown = await decodeReply(body, { temporaryReferences });
    return Array.isArray(args) ? args : undefined;
  } catch {
    return undefined;
  }
}

async function respondToServerFunctionRequest(request: Request): Promise<Response> {
  if (request.method !== "POST") return textResponse("Only POST", 405, { Allow: "POST" });

  // Also the CSRF protection: a form cannot set a header, and fetch() from another site needs permission for it
  // (CORS).
  const serverFunctionId = request.headers.get(SERVER_FUNCTION_ID_HEADER);
  if (!serverFunctionId) return textResponse(`The header ${SERVER_FUNCTION_ID_HEADER} is missing`, 400);
  if (request.headers.get(BUILD_ID_HEADER) !== buildId) return textResponse("Different build", 409);

  const serverFunction = await loadServerFunction(serverFunctionId);
  if (!serverFunction) return textResponse("Unknown server function", 404);

  const body = await readBody(request);
  // Values that cannot go to the server, such as JSX as an argument, come back in the response as the same value.
  const temporaryReferences = createTemporaryReferenceSet();
  const args = body === undefined ? undefined : await decodeArguments(body, temporaryReferences);
  if (!args) return textResponse("The arguments cannot be read", 400);

  let payload: ArrayBuffer;
  try {
    const returnValue = await runServerFunction(() => serverFunction(...args));
    payload = await renderReturnValue(returnValue, temporaryReferences, request.signal);
  } catch (error) {
    return respondToThrownValue(error);
  }
  const headers = new Headers({ ...endpointHeaders(), "Content-Type": `${SERVER_COMPONENT_CONTENT_TYPE}; charset=utf-8` });
  appendResponseCookies(headers);
  return new Response(payload, { headers });
}

export function createServerFunctionsEndpoint(options: ServerFunctionsOptions): ServerFunctionsEndpoint {
  if (!options.path.startsWith("/")) {
    throw new Error(`[trita] serverFunctions({ path }): the path must start with "/", not "${options.path}".`);
  }
  if (options.encryptionKey !== undefined) setEncryptionKey(options.encryptionKey);
  return {
    path: options.path,
    announceInCurrentRequest() {
      const scope = getCurrentRequestScope();
      if (!scope) throw new Error("[trita] serverFunctions() only works inside the request scope: add the request scope before it.");
      scope.serverFunctionsPath = options.path;
    },
    respond: (request) => respondToServerFunctionRequest(request),
  };
}

export type ServerFunctionFromFormOutcome =
  /** Send this response: 400, 404, or 303 for redirect(). */
  | { kind: "response"; response: Response }
  /** The function ran: render the page, which shows the result. */
  | { kind: "render-page" };

/** `$ACTION_ID_<id>`, or with bound values `$ACTION_REF_<n>` with `{"id": …}` in `$ACTION_<n>:0`. */
function readServerFunctionIdFromForm(formData: FormData): string | undefined {
  for (const name of formData.keys()) {
    if (name.startsWith("$ACTION_ID_")) return name.slice("$ACTION_ID_".length);
    if (name.startsWith("$ACTION_REF_")) {
      const boundFunction = formData.get(`$ACTION_${name.slice("$ACTION_REF_".length)}:0`);
      if (typeof boundFunction !== "string") return undefined;
      try {
        const id = (JSON.parse(boundFunction) as { id?: unknown } | null)?.id;
        return typeof id === "string" ? id : undefined;
      } catch {
        return undefined; // not JSON: decodeAction() decides
      }
    }
  }
  return undefined;
}

/**
 * Runs the server function of a form that was submitted without JavaScript. formData is the body, if that is
 * multipart/form-data. Such a form needs CSRF protection in front of it.
 */
export async function runServerFunctionFromForm(formData: FormData | undefined): Promise<ServerFunctionFromFormOutcome> {
  const scope = getCurrentRequestScope();
  if (!scope) throw new Error("[trita] runServerFunctionFromForm() only works inside the request scope: add the request scope before it.");
  const plainResponse = (text: string, status: number): ServerFunctionFromFormOutcome => ({
    kind: "response",
    response: new Response(text, {
      status,
      headers: { "Cache-Control": SERVER_FUNCTION_CACHE_CONTROL, "Content-Type": "text/plain; charset=UTF-8" },
    }),
  });
  if (!formData || ![...formData.keys()].some((name) => name.startsWith("$ACTION_"))) {
    return plainResponse("No form with a server function", 400);
  }

  // Before decodeAction(), which fails on an unknown id with an assertion of plugin-rsc.
  const serverFunctionId = readServerFunctionIdFromForm(formData);
  if (serverFunctionId !== undefined && !(await loadServerFunction(serverFunctionId))) {
    return plainResponse("Unknown server function", 404);
  }
  let serverFunction: unknown;
  try {
    serverFunction = await decodeAction(formData);
  } catch {
    // The function itself loaded above, so these are fields that React cannot read.
  }
  if (typeof serverFunction !== "function") return plainResponse("No form with a server function", 400);

  let result: unknown;
  try {
    result = await runServerFunction(serverFunction as () => unknown);
  } catch (error) {
    if (!(error instanceof ResponseSignal)) throw error;
    const headers = new Headers(error.response.headers);
    appendResponseCookies(headers);
    if (getRedirectLocation(error.response)) {
      headers.set("Cache-Control", SERVER_FUNCTION_CACHE_CONTROL);
      return { kind: "response", response: new Response(null, { status: 303, headers }) };
    }
    scope.responseCookies = undefined; // they are in this response, so nothing may add them again
    const { body, status, statusText } = error.response;
    throw new ResponseSignal(new Response(body, { status, statusText, headers }));
  }
  scope.serverFunctionResult = { serverFunctionId: readServerFunctionIdFromForm(formData), result };
  scope.formState = await decodeFormState(result, formData);
  return { kind: "render-page" };
}
