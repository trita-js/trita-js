/// <reference path="../env.d.ts" />
import type { ReactNode } from "react";
import { BUILD_ID_HEADER, SERVER_COMPONENT_CONTENT_TYPE } from "./shared-with-server.ts";

export class ServerComponentError extends Error {
  override name = "ServerComponentError";
  constructor(
    /** After redirects. Empty for a Response that you made yourself. */
    readonly url: string,
    reason: string,
    /** The HTTP status of the response. */
    readonly status: number,
    /** The response came from another build: reload the page. */
    readonly isFromOtherBuild = false,
  ) {
    super(`Server component${url && ` ${url}`}: ${reason}`);
  }
}

/**
 * The server component in a response of renderServerComponentResponse(), as a React node to render. Throws a
 * ServerComponentError if the response has no server component, or one from another build than this page. The status is
 * yours: a 422 with a server component is parsed like any other.
 *
 *   const results = await parseServerComponent(await fetch(`/offers/results${query}`, { signal }));
 */
export async function parseServerComponent(response: Response): Promise<ReactNode> {
  if (typeof window === "undefined") {
    throw new Error("[trita] parseServerComponent() only works in the browser: call it in an event handler or an effect.");
  }
  const contentType = response.headers.get("content-type");
  if (contentType?.split(";")[0]!.trim().toLowerCase() !== SERVER_COMPONENT_CONTENT_TYPE || !response.body) {
    throw new ServerComponentError(
      response.url,
      `status ${response.status} with ${contentType ?? "no content type"}, not a server component`,
      response.status,
    );
  }
  const responseBuildId = response.headers.get(BUILD_ID_HEADER);
  if (responseBuildId !== __TRITA_BUILD_ID__) {
    throw new ServerComponentError(
      response.url,
      `different build (${responseBuildId ?? "none"}, this page: ${__TRITA_BUILD_ID__})`,
      response.status,
      true,
    );
  }
  // Not at the top: in the ssr environment this module would replace the module loader, in the middle of a render.
  const { createFromReadableStream } = await import("@vitejs/plugin-rsc/browser");
  return createFromReadableStream<ReactNode>(response.body);
}
