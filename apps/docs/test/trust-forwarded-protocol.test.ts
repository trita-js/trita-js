import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { trustForwardedProtocol } from "@/middleware/trust-forwarded-protocol";

/** A real server: the request of @hono/node-server is not an ordinary Request. */
let server: ReturnType<typeof serve>;
let host = "";

beforeAll(async () => {
  const app = new Hono();
  app.use(trustForwardedProtocol);
  app.use(csrf());
  app.get("/page", (c) => c.text(c.req.url));
  app.post("/form", async (c) => c.text(`${c.req.url} ${String((await c.req.formData()).get("title"))}`));
  await new Promise<void>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () => resolve());
  });
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe("trustForwardedProtocol", () => {
  test("https only when the proxy says so", async () => {
    const urlSeenWith = async (headers: Record<string, string>) => (await fetch(`http://${host}/page?a=1`, { headers })).text();
    expect(await urlSeenWith({ "x-forwarded-proto": "https" })).toBe(`https://${host}/page?a=1`);
    expect(await urlSeenWith({ "x-forwarded-proto": "http" })).toBe(`http://${host}/page?a=1`);
    expect(await urlSeenWith({})).toBe(`http://${host}/page?a=1`);
  });

  test("a form over https passes csrf() and keeps its body", async () => {
    const post = (headers: Record<string, string>) =>
      fetch(`http://${host}/form`, {
        method: "POST",
        body: new URLSearchParams({ title: "Hello" }),
        headers: { origin: `https://${host}`, ...headers },
      });
    const response = await post({ "x-forwarded-proto": "https" });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(`https://${host}/form Hello`);
    expect((await post({})).status).toBe(403);
  });
});
