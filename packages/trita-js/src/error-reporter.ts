import { explainThrownResponse } from "./thrown-responses.ts";

export interface ReportedErrorDetails {
  request: Request;
  /** true: the visitor got an error. false: the response was sent, without the part inside <Suspense> that failed. */
  didRequestFail: boolean;
}

export type ErrorReporter = (error: unknown, details: ReportedErrorDetails) => void | Promise<void>;

let currentErrorReporter: ErrorReporter | undefined;

/**
 * Sends the errors on the server to your logging, instead of to console.error(). Call it once, at startup: it is for
 * the whole process. Not for notFound(), redirect() and ResponseSignal.
 *
 *   setErrorReporter((error, { request, didRequestFail }) => logger.error({ error, url: request.url, didRequestFail }));
 */
export function setErrorReporter(errorReporter: ErrorReporter | undefined): void {
  currentErrorReporter = errorReporter;
}

function logError(error: unknown, { didRequestFail }: ReportedErrorDetails): void {
  if (didRequestFail) console.error(error);
  else console.error("[trita] Error in a part inside <Suspense>:", error);
}

/** For an adapter. Never throws: an error reporter that fails must not break the response. */
export function reportServerError(error: unknown, details: ReportedErrorDetails): void {
  error = explainThrownResponse(error);
  if (!currentErrorReporter) return logError(error, details);
  const logBothErrors = (reporterError: unknown) => {
    logError(error, details);
    console.error("[trita] The error reporter failed:", reporterError);
  };
  try {
    Promise.resolve(currentErrorReporter(error, details)).catch(logBothErrors);
  } catch (reporterError) {
    logBothErrors(reporterError);
  }
}

/** The visitor left, which stopped the work: not an error. An error of the app that comes after it still is one. */
export const isAbortOfRequest = (error: unknown, request: Request): boolean =>
  request.signal.aborted && error === request.signal.reason;
