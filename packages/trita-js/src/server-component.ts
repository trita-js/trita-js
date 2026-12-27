import type { ReactElement } from "react";
import { renderToReadableStream } from "@vitejs/plugin-rsc/rsc/server";
import { buildId } from "./build-id.ts";
import { BUILD_ID_HEADER, SERVER_COMPONENT_CONTENT_TYPE } from "./client/shared-with-server.ts";
import { collectRenderErrors, createIdentifierPrefixForRender, registerRenderError } from "./render-to-html.tsx";
import { getCurrentRequestScope } from "./request-scope.ts";
import { checkedSnapshotOf, varyFromReport } from "./cache/cache-headers.ts";
import { reportCacheHeaderContradictions, warnAboutCacheReportWithoutHeader } from "./cache/cache-header-contradictions.ts";
import { mayAnySharedCacheStore } from "./cache/cache-control.ts";
import { reportMisconfiguration } from "./misconfiguration.ts";

/**
 * For an adapter. Awaited completely, because a payload has no shell: an error would come after the status was sent.
 * Every error throws, also one inside <Suspense>.
 */
export async function renderServerComponentPayload(request: Request, element: ReactElement): Promise<ArrayBuffer> {
  const errorsByDigest = new Map<string, unknown>();
  const payloadStream = collectRenderErrors(errorsByDigest, () =>
    renderToReadableStream(element, {
      signal: request.signal,
      identifierPrefix: createIdentifierPrefixForRender(),
      onError: registerRenderError,
    }),
  );
  const payload = await new Response(payloadStream).arrayBuffer();
  const firstError = errorsByDigest.values().next();
  if (!firstError.done) throw firstError.value;
  if ([...(getCurrentRequestScope()?.cspSourcesOfThisPage.values() ?? [])].some((sources) => sources.size)) {
    reportMisconfiguration(
      "[trita] addCspHashOfText() or addCspSrc() in a server component that is fetched (renderServerComponentResponse()): " +
        "the page in the browser keeps its own policy, so what this part needs stays blocked (and React does not run a <script> it inserts). " +
        "Render it in the page itself.",
    );
  }
  return payload;
}

export const serverComponentResponseHeaders = (): Record<string, string> => ({
  "Content-Type": `${SERVER_COMPONENT_CONTENT_TYPE}; charset=utf-8`,
  [BUILD_ID_HEADER]: buildId,
});

/** For an adapter: the Vary of the handler, with what the server component read. */
export async function varyOfServerComponent(handlerHeaders: Headers): Promise<string | undefined> {
  const scope = getCurrentRequestScope();
  // Under httpCacheHeaders() that one sets Vary, and checks.
  if (!scope || scope.isUnderHttpCacheHeaders) return undefined;
  warnAboutCacheReportWithoutHeader(scope, handlerHeaders);
  const report = await checkedSnapshotOf(scope.cacheReport, { isComplete: true });
  const vary = varyFromReport(report, handlerHeaders.get("vary"));
  if (mayAnySharedCacheStore(handlerHeaders)) {
    const headers = new Headers(handlerHeaders);
    if (vary) headers.set("vary", vary);
    reportCacheHeaderContradictions(scope.cacheReport, report, headers);
  }
  return vary;
}

/**
 * A server component as a Response, for parseServerComponent() in trita-js/client. Give it a URL of its own, not that
 * of a page.
 */
export async function renderServerComponentResponse(request: Request, element: ReactElement, init: ResponseInit = {}): Promise<Response> {
  const payload = await renderServerComponentPayload(request, element);
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(serverComponentResponseHeaders())) if (!headers.has(name)) headers.set(name, value);
  const vary = await varyOfServerComponent(headers);
  if (vary) headers.set("vary", vary);
  return new Response(payload, { ...init, headers });
}
