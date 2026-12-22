import { describe, expect, test } from "vitest";
import { createRenderErrorDigest, readRenderErrorMeaning } from "../src/client/shared-with-server.ts";

describe("the meaning of an error in its digest", () => {
  test("an ordinary error: only a number, no meaning", () => {
    expect(createRenderErrorDigest(0, undefined)).toBe("trita-0");
    expect(readRenderErrorMeaning("trita-0")).toBeUndefined();
  });

  test("notFound() and redirect() go there and back", () => {
    const notFound = { kind: "not-found" } as const;
    const redirect = { kind: "redirect", location: "https://example.com/a;b?c=d" } as const;
    expect(readRenderErrorMeaning(createRenderErrorDigest(2, notFound))).toEqual(notFound);
    expect(readRenderErrorMeaning(createRenderErrorDigest(3, redirect))).toEqual(redirect);
  });

  test("digests that Trita.js did not make have no meaning", () => {
    for (const digest of [undefined, null, 42, "", "NEXT_REDIRECT;replace;/x", "trita-1;redirect", "trita-1;something"]) {
      expect(readRenderErrorMeaning(digest)).toBeUndefined();
    }
  });
});
