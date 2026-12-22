import { Hono } from "hono";
import { afterEach, describe, expect, test, vi } from "vitest";
import { requestScope } from "../src/adapters/hono/request-scope.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A Hono app that answers with the message of an error, so a test can read it. */
function honoAppWith(setup: (app: Hono) => void) {
  const app = new Hono();
  setup(app);
  app.get("/", (c) => c.text("ok"));
  app.onError((error, c) => c.text(error.message, 500));
  return app;
}

describe("in dev: an error", () => {
  test("Hono: a second request scope", async () => {
    const app = honoAppWith((app) => {
      app.use(requestScope());
      app.use(requestScope());
    });
    expect(await (await app.request("/")).text()).toMatch(/A second request scope inside the first/);
  });

});

describe("in production: a warning, once, and the app goes on", () => {
  test("a second request scope: 200, one warning for two requests", async () => {
    vi.stubEnv("DEV", false);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = honoAppWith((app) => {
      app.use(requestScope());
      app.use(requestScope());
    });
    expect(await (await app.request("/")).text()).toBe("ok");
    expect(await (await app.request("/")).text()).toBe("ok");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/A second request scope inside the first/);
  });
});
