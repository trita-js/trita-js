import { afterEach, describe, expect, test, vi } from "vitest";
import { isAbortOfRequest, reportServerError, setErrorReporter } from "../src/error-reporter.ts";

const request = new Request("http://localhost/");
const error = new Error("broken");

afterEach(() => {
  setErrorReporter(undefined);
  vi.restoreAllMocks();
});

describe("setErrorReporter()", () => {
  test("without one: console.error()", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    reportServerError(error, { request, didRequestFail: true });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(error);
  });

  test("gets the error and the request, and replaces console.error()", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const errorReporter = vi.fn();
    setErrorReporter(errorReporter);
    reportServerError(error, { request, didRequestFail: false });
    expect(errorReporter).toHaveBeenCalledExactlyOnceWith(error, { request, didRequestFail: false });
    expect(consoleError).not.toHaveBeenCalled();
  });

  const reporterError = new Error("no connection");
  test.each([
    ["throws", () => { throw reporterError; }],
    ["rejects", async () => { throw reporterError; }],
  ])("one that %s: both errors go to console.error(), and nothing throws", async (_name, errorReporter) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    setErrorReporter(errorReporter);
    reportServerError(error, { request, didRequestFail: true });
    await vi.waitFor(() => expect(consoleError.mock.calls.map((call) => call.at(-1))).toEqual([error, reporterError]));
  });
});

test("isAbortOfRequest(): only the reason of the abort, not an error of the app after the visitor left", () => {
  const leave = new AbortController();
  const abortedRequest = new Request("http://localhost/", { signal: leave.signal });
  leave.abort();
  expect(isAbortOfRequest(abortedRequest.signal.reason, abortedRequest)).toBe(true);
  expect(isAbortOfRequest(error, abortedRequest)).toBe(false);
  expect(isAbortOfRequest(undefined, request)).toBe(false);
});
