/**
 * A server function could not be called. An error in the function itself is a status 500: its message stays on the
 * server.
 */
export class ServerFunctionError extends Error {
  override name = "ServerFunctionError";
  constructor(
    /** The id of the server function: the file (as a hash) and the name of the export. */
    readonly serverFunctionId: string,
    reason: string,
    /** The HTTP status of the response; 0 if no response came. */
    readonly status: number,
    /** The response came from another build: reload the page. */
    readonly isFromOtherBuild = false,
  ) {
    super(`Server function ${serverFunctionId}: ${reason}`);
  }
}
