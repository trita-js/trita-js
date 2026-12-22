import type { MiddlewareHandler } from "hono";

/** Gives the request the protocol of the visitor. Only behind a proxy that sets X-Forwarded-Proto: anyone can send it. */
export const trustForwardedProtocol: MiddlewareHandler = async (c, next) => {
  if (c.req.header("X-Forwarded-Proto") === "https") {
    const { method, headers, body, signal } = c.req.raw;
    const url = new URL(c.req.url);
    url.protocol = "https:";
    // From its parts: new Request(url, request) does not take over the request of @hono/node-server.
    c.req.raw = new Request(url, {
      method,
      headers,
      signal,
      ...(method !== "GET" && method !== "HEAD" && { body, duplex: "half" }),
    } as RequestInit);
  }
  await next();
};
