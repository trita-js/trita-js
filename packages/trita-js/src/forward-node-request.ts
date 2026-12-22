import type { IncomingMessage, ServerResponse } from "node:http";
import { toNodeHandler } from "srvx/node";
import type { ServerEntry } from "./server-entry.ts";

export async function forwardNodeRequestToEntry(entry: ServerEntry, request: IncomingMessage, response: ServerResponse) {
  return toNodeHandler(entry.fetch)(request, response);
}
