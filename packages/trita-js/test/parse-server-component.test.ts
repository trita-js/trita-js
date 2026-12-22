import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { parseServerComponent, ServerComponentError } from "../src/client/server-component.ts";

// What React makes of the payload needs a browser. Here: the checks before it, and that it gets the body.
vi.mock("@vitejs/plugin-rsc/browser", () => ({
  createFromReadableStream: async (stream: ReadableStream) => `parsed: ${await new Response(stream).text()}`,
}));

beforeEach(() => void vi.stubGlobal("window", {}));
afterEach(() => void vi.unstubAllGlobals());

const createResponse = (status: number, headers: Record<string, string>) => new Response("payload", { status, headers });
const headersOfThisBuild = { "content-type": "text/x-component; charset=utf-8", "x-trita-build": "test" };

async function errorOf(response: Response): Promise<ServerComponentError> {
  const error = await parseServerComponent(response).catch((thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(ServerComponentError);
  return error as ServerComponentError;
}

describe("parseServerComponent()", () => {
  test("a server component: parsed, whatever its status", async () => {
    expect(await parseServerComponent(createResponse(200, headersOfThisBuild))).toBe("parsed: payload");
    expect(await parseServerComponent(createResponse(422, headersOfThisBuild))).toBe("parsed: payload");
  });

  test("something else, such as the HTML of an error page or a login page: an error with the status", async () => {
    for (const status of [200, 404, 500]) {
      const error = await errorOf(createResponse(status, { "content-type": "text/html; charset=utf-8" }));
      expect(error).toMatchObject({ status, isFromOtherBuild: false });
      expect(error.message).toBe(`Server component: status ${status} with text/html; charset=utf-8, not a server component`);
    }
    expect((await errorOf(new Response(null, { status: 204 }))).message).toContain("status 204 with no content type");
  });

  test("from another build, or without a build: isFromOtherBuild", async () => {
    expect(await errorOf(createResponse(200, { ...headersOfThisBuild, "x-trita-build": "older" }))).toMatchObject({ isFromOtherBuild: true });
    expect(await errorOf(createResponse(200, { "content-type": "text/x-component" }))).toMatchObject({ isFromOtherBuild: true });
  });

  test("on the server: an error that says where it does work", async () => {
    vi.unstubAllGlobals();
    await expect(parseServerComponent(createResponse(200, headersOfThisBuild))).rejects.toThrow("only works in the browser");
  });
});
