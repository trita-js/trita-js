import { createArgumentsKey } from "./arguments-key.ts";
import { getCurrentRequestScope } from "./request-scope.ts";

export type MemoizedPerRequest<Arguments extends unknown[], Result> = (...args: Arguments) => Promise<Result>;

/**
 * Remembers the result of an async function for the rest of this request, per combination of arguments. Plain
 * objects with the same content are the same argument; any other object is only the same as itself. The next request
 * starts empty: for data between requests there is cacheResult().
 *
 *   export const getPost = memoizePerRequest((slug: string) => posts.findBySlug(slug));
 */
export function memoizePerRequest<Arguments extends unknown[], Result>(
  load: (...args: Arguments) => Result | Promise<Result>,
): MemoizedPerRequest<Arguments, Awaited<Result>> {
  const memoized = (...args: Arguments): Promise<Awaited<Result>> => {
    const scope = getCurrentRequestScope();
    if (!scope) {
      throw new Error("[trita] memoizePerRequest() only works inside the request scope (with Hono: app.use(requestScope())).");
    }
    let resultsOfThisFunction = scope.memoizedResults.get(memoized);
    if (!resultsOfThisFunction) scope.memoizedResults.set(memoized, (resultsOfThisFunction = new Map()));

    const argumentsKey = createArgumentsKey(args, (value) => {
      if (!scope.numbersByArgument.has(value)) scope.numbersByArgument.set(value, scope.numbersByArgument.size);
      return `#${scope.numbersByArgument.get(value)}`;
    });
    let promise = resultsOfThisFunction.get(argumentsKey) as Promise<Awaited<Result>> | undefined;
    if (!promise) {
      // .then() so that a synchronous throw also becomes a rejected Promise.
      promise = Promise.resolve().then(() => load(...args)) as Promise<Awaited<Result>>;
      // No "unhandled rejection" for a call that nobody waits for.
      promise.catch(() => {});
      resultsOfThisFunction.set(argumentsKey, promise);
    }
    return promise;
  };
  return memoized;
}
