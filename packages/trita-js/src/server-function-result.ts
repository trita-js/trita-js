import { getCurrentRequestScope } from "./request-scope.ts";

/**
 * What this server function returned for the form that was submitted, as { result }; undefined if it did not run. For
 * example to choose the status of the page:
 *
 *   const hasInputError = getServerFunctionResult(signUp)?.result.error;
 *   return renderHtmlResponse(c, <SignUpPage />, hasInputError ? 422 : 200);
 */
export function getServerFunctionResult<ServerFunction extends (...args: never[]) => unknown>(
  serverFunction: ServerFunction,
): { result: Awaited<ReturnType<ServerFunction>> } | undefined;
/** Whichever server function ran, for an inline one that you cannot import. The type is not checked. */
export function getServerFunctionResult<Result = unknown>(): { result: Result } | undefined;
export function getServerFunctionResult(serverFunction?: unknown): { result: unknown } | undefined {
  const outcome = getCurrentRequestScope()?.serverFunctionResult;
  if (serverFunction === undefined) return outcome && { result: outcome.result };
  const serverFunctionId = (serverFunction as { $$id?: unknown } | null)?.$$id;
  if (typeof serverFunctionId !== "string") {
    throw new TypeError(
      "[trita] getServerFunctionResult(): this is not a server function. Pass a function from a file with \"use server\".",
    );
  }
  return outcome?.serverFunctionId === serverFunctionId ? { result: outcome.result } : undefined;
}
