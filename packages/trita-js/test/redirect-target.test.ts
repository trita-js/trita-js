import { describe, expect, test } from "vitest";
import { metaRefreshContent, readRedirectTarget } from "../src/client/redirect-target.ts";

describe("where the browser may go on a redirect() from the server", () => {
  const page = "https://example.com/cars/yaris";

  test("a path, or a URL on another site over http(s): resolved against the page", () => {
    expect(readRedirectTarget("/thanks", page)?.href).toBe("https://example.com/thanks");
    expect(readRedirectTarget("thanks?from=form", page)?.href).toBe("https://example.com/cars/thanks?from=form");
    expect(readRedirectTarget("https://other.example/x", page)?.href).toBe("https://other.example/x");
  });

  test("javascript:, data: and other schemes: no target, because the browser would run or show them on this site", () => {
    for (const location of ["javascript:alert(document.cookie)", " JavaScript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "blob:https://example.com/1"]) {
      expect(readRedirectTarget(location, page)).toBeUndefined();
      expect(metaRefreshContent(location, page)).toBeUndefined();
    }
  });

  test("the <meta> refresh: the location as it is, with quotes encoded, because the browser removes them around a URL", () => {
    expect(metaRefreshContent("/thanks?from=stream;part", page)).toBe("0;url=/thanks?from=stream;part");
    expect(metaRefreshContent("https://other.example/x", page)).toBe("0;url=https://other.example/x");
    expect(metaRefreshContent("'javascript:alert(1)'", page)).toBe("0;url=%27javascript:alert(1)%27");
    expect(metaRefreshContent('"javascript:alert(1)"', page)).toBe("0;url=%22javascript:alert(1)%22");
  });
});
