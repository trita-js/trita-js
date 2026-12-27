import { afterEach, beforeEach, expect, test, vi } from "vitest";

type CallServerFunction = (id: string, args: unknown[]) => Promise<unknown>;

const plugin = vi.hoisted(() => ({ callServerFunction: undefined as unknown }));
vi.mock("@vitejs/plugin-rsc/browser", () => ({
  setServerCallback: (callback: unknown) => (plugin.callServerFunction = callback),
  createTemporaryReferenceSet: () => new Map(),
  encodeReply: async (args: unknown[]) => {
    if (args[0] === "cannot be sent") throw new Error("cannot be sent");
    return JSON.stringify(args);
  },
  createFromFetch: async (response: Promise<Response>) => (await response).json(),
}));
vi.mock("../src/client/page-settings.ts", () => ({ readPageSettings: () => ({ serverFunctionsPath: "/_functions" }) }));

const call: CallServerFunction = (id, args) => (plugin.callServerFunction as CallServerFunction)(id, args);

/** The requests in the order in which they were sent; answer() is the response of the server. */
let requests: { body: unknown; answer: (response: Response) => void; fail: () => void }[];

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 5));

const browserLocation = { href: "https://example.com/list?page=2#top", assign: vi.fn(), reload: vi.fn() };

beforeEach(async () => {
  vi.clearAllMocks();
  requests = [];
  vi.stubGlobal("fetch", (_url: string, { body }: { body: string }) =>
    new Promise<Response>((answer, reject) => requests.push({ body: JSON.parse(body), answer, fail: () => reject(new Error("offline")) })),
  );
  vi.stubGlobal("document", { baseURI: "https://example.com/" });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
  vi.stubGlobal("window", { location: browserLocation });
  vi.resetModules();
  await import("../src/client/call-server-function.ts");
});
afterEach(() => vi.unstubAllGlobals());

test("calls at the same time are sent one by one, in order, with the arguments of the moment of the call", async () => {
  const cart = { quantity: 1 };
  const first = call("add", [cart]);
  cart.quantity = 2;
  const second = call("add", [cart]);
  cart.quantity = 3;
  await nextTurn();
  expect(requests.map(({ body }) => body)).toEqual([[{ quantity: 1 }]]);
  requests[0]!.answer(Response.json("first"));
  expect(await first).toBe("first");
  await nextTurn();
  expect(requests.map(({ body }) => body)).toEqual([[{ quantity: 1 }], [{ quantity: 2 }]]);
  requests[1]!.answer(Response.json("second"));
  expect(await second).toBe("second");
});

test("a call that fails does not hold up the next one", async () => {
  const calls = [call("add", ["offline"]), call("add", ["cannot be sent"]), call("add", ["error"]), call("add", ["works"])];
  const results = Promise.allSettled(calls);
  await nextTurn();
  requests[0]!.fail();
  await nextTurn();
  requests[1]!.answer(new Response(null, { status: 500 }));
  await nextTurn();
  requests[2]!.answer(Response.json("done"));
  expect((await results).map(({ status }) => status)).toEqual(["rejected", "rejected", "rejected", "fulfilled"]);
});

// The page can stay: for a redirect to a download.
test("a redirect does not hold up the next call, and stays pending itself", async () => {
  let isSettled = false;
  void call("leave", []).finally(() => (isSettled = true));
  const next = call("add", []);
  await nextTurn();
  requests[0]!.answer(new Response(null, { status: 204, headers: { "x-trita-redirect": "/file.pdf" } }));
  await nextTurn();
  requests[1]!.answer(Response.json("done"));
  expect(await next).toBe("done");
  expect(isSettled).toBe(false);
});

test.each([
  ["/list?page=2#comments", 1],
  ["/list?page=2#top", 1],
  ["/list?page=2", 0],
  ["/list?page=3#comments", 0],
  ["/other#top", 0],
])("a redirect to %s loads the page again when the browser would only scroll", async (location, reloads) => {
  void call("leave", []);
  await nextTurn();
  requests[0]!.answer(new Response(null, { status: 204, headers: { "x-trita-redirect": location } }));
  await nextTurn();
  expect(browserLocation.assign).toHaveBeenCalledExactlyOnceWith(new URL(location, "https://example.com/"));
  expect(browserLocation.reload).toHaveBeenCalledTimes(reloads);
});
