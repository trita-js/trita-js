import { afterEach, describe, expect, test, vi } from "vitest";
import { getRequestUrl as getRequestUrlInClient } from "../src/client/url.ts";
import { useUrl as useUrlOnServer } from "../src/client.server.ts";
import { PAGE_SETTINGS_ELEMENT_ID } from "../src/client/shared-with-server.ts";

afterEach(() => vi.unstubAllGlobals());

describe("getRequestUrl() in the browser", () => {
  test("the URL that the server saw, also after the address changed, and a new object every time", () => {
    const settings = { textContent: JSON.stringify({ url: "https://example.com/articles?page=2" }) };
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { getElementById: (id: string) => (id === PAGE_SETTINGS_ELEMENT_ID ? settings : null) });
    vi.stubGlobal("location", { href: "https://example.com/articles?page=9" });
    getRequestUrlInClient().searchParams.set("page", "3");
    expect(getRequestUrlInClient().href).toBe("https://example.com/articles?page=2");
  });

  test("on a page that Trita.js did not render: an error", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", { getElementById: () => null });
    expect(() => getRequestUrlInClient()).toThrow(/no settings from the server/);
  });
});

test("useUrl() in a server component: an error that names getRequestUrl()", () => {
  expect(() => useUrlOnServer()).toThrow(/only works in a client component.*getRequestUrl\(\)/);
});
