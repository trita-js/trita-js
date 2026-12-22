/** What notFound() throws. */
export class NotFoundSignal extends Error {
  constructor() {
    super("Not Found");
    this.name = "NotFoundSignal";
  }
}

/**
 * Throw it to send a response of your own, also from a server component outside <Suspense>. redirect() throws one.
 *
 *   throw new ResponseSignal(new Response("Gone", { status: 410 }));
 */
export class ResponseSignal extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super(`Response with status ${response.status}`);
    this.name = "ResponseSignal";
    this.response = response;
  }
}

export type RedirectStatus = 301 | 302 | 303 | 307 | 308;

/** Shows the 404 page of the app. Call it outside <Suspense>: in a streamed part the status has already been sent. */
export function notFound(): never {
  throw new NotFoundSignal();
}

/**
 * Redirects, by default with 303: after a POST the browser then does a GET. The location may be relative. Call it
 * outside <Suspense>: in a streamed part the status has already been sent.
 */
export function redirect(
  location: string,
  status: RedirectStatus = 303,
  options: { headers?: HeadersInit } = {},
): never {
  const headers = new Headers(options.headers);
  // A header takes no other characters. What is encoded already stays as it is.
  headers.set("Location", location.replace(/[\u0080-\uffff]+/g, encodeURIComponent));
  throw new ResponseSignal(new Response(null, { status, headers }));
}

/** Undefined: not a redirect. */
export const getRedirectLocation = ({ status, headers }: Response): string | undefined =>
  status >= 300 && status < 400 ? (headers.get("Location") ?? undefined) : undefined;

/** A thrown Response is an error like any other: this says what to throw instead. */
export function explainThrownResponse(error: unknown): unknown {
  // Hono wraps a thrown value that is not an Error in one without a message.
  const response = error instanceof Error && !error.message ? error.cause : error;
  if (!(response instanceof Response)) return error;
  return new Error(`[trita] A thrown Response (status ${response.status}) is not sent. Use throw new ResponseSignal(response).`, { cause: error });
}

/** A header of response itself wins; Set-Cookie is added instead of replaced. */
export function withDefaultHeaders(response: Response, defaultHeaders: HeadersInit): Response {
  const headers = new Headers(defaultHeaders);
  for (const [name, value] of response.headers) {
    if (name === "set-cookie") headers.append(name, value);
    else headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
