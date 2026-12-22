import { describe, expect, test, vi } from "vitest";
import { reportServerError, setErrorReporter } from "../src/error-reporter.ts";
import { redirect, ResponseSignal } from "../src/thrown-responses.ts";

function caught(work: () => unknown): unknown {
  try {
    work();
  } catch (error) {
    return error;
  }
  throw new Error("nothing was thrown");
}

describe("redirect()", () => {
  test("throws a ResponseSignal, which is an Error, so that Hono does not wrap it", () => {
    const signal = caught(() => redirect("/a?b=c", 303, { headers: { "Set-Cookie": "a=1" } }));
    expect(signal).toBeInstanceOf(ResponseSignal);
    expect(signal).toBeInstanceOf(Error);
    const { response } = signal as ResponseSignal;
    expect([response.status, response.headers.get("location"), response.headers.get("set-cookie")]).toEqual([303, "/a?b=c", "a=1"]);
  });

  test("characters that a header does not take are encoded, and what is encoded already stays", () => {
    const { response } = caught(() => redirect("/zoek/łódź%20🙂?q=é#ü")) as ResponseSignal;
    expect(response.headers.get("location")).toBe("/zoek/%C5%82%C3%B3d%C5%BA%20%F0%9F%99%82?q=%C3%A9#%C3%BC");
  });
});

describe("a thrown Response", () => {
  const reported = (error: unknown) => {
    const errorReporter = vi.fn();
    setErrorReporter(errorReporter);
    reportServerError(error, { request: new Request("https://example.com/"), didRequestFail: true });
    setErrorReporter(undefined);
    return errorReporter.mock.calls[0]![0];
  };

  test("the error reporter hears what to throw instead, also when Hono wrapped it", () => {
    const response = new Response(null, { status: 410 });
    for (const error of [response, new Error(undefined, { cause: response })]) {
      expect(reported(error).message).toContain("(status 410) is not sent. Use throw new ResponseSignal(response)");
    }
  });

  test("an error of the app with a response as its cause is reported as it is", () => {
    const error = new Error("CMS failed", { cause: new Response(null, { status: 401 }) });
    expect(reported(error)).toBe(error);
  });
});
