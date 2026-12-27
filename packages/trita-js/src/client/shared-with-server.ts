// In client/, because client code must not import server code.

/** On responses of the server, and on the call of a server function. */
export const BUILD_ID_HEADER = "x-trita-build";

/** The React convention. */
export const SERVER_COMPONENT_CONTENT_TYPE = "text/x-component";

/** What the browser needs to hydrate the page, besides its RSC payload. */
export interface PageSettings {
  /** As the server saw it, for getRequestUrl(), and for useUrl() during hydration. */
  url: string;
  /** Missing without serverFunctions(). */
  serverFunctionsPath?: string;
  /** The result for useActionState as an RSC payload, after a form without JavaScript. */
  formState?: string;
}

/** Where the browser keeps the PageSettings once it has read them. */
export const PAGE_SETTINGS_GLOBAL = "__tritaPage";

/**
 * JSON blocks, which a Content Security Policy does not apply to: the settings of every page, and the payload of a
 * page that rendered completely.
 */
export const PAGE_SETTINGS_ELEMENT_ID = "trita-page-settings";
export const PAGE_PAYLOAD_ATTRIBUTE = "data-trita-payload";

/**
 * The payload of a page that streams: an array, until the client entry replaces it with an object with its own
 * push().
 */
export const PAGE_PAYLOAD_GLOBAL = "__tritaPagePayload";

/** A piece of the payload in the HTML: text, or base64 for bytes that are not UTF-8, such as those of a typed array. */
export type PagePayloadPiece = string | { base64: string };

// ignoreBOM: a piece that starts with U+FEFF keeps it.
const utf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const utf8Encoder = new TextEncoder();

export function createPagePayloadPiece(bytes: Uint8Array): PagePayloadPiece {
  try {
    return utf8Decoder.decode(bytes);
  } catch {
    let binaryText = "";
    for (const byte of bytes) binaryText += String.fromCharCode(byte);
    return { base64: btoa(binaryText) };
  }
}

export const readPagePayloadPiece = (piece: PagePayloadPiece): Uint8Array =>
  typeof piece === "string" ? utf8Encoder.encode(piece) : Uint8Array.from(atob(piece.base64), (character) => character.charCodeAt(0));

export const SERVER_FUNCTION_ID_HEADER = "x-trita-server-function";

/** Not a 3xx: fetch() would follow that by itself. */
export const SERVER_FUNCTION_REDIRECT_HEADER = "x-trita-redirect";

/** The browser only gets the digest of an error, so that carries the meaning. A digest is public. */
export type RenderErrorMeaning = { kind: "not-found" } | { kind: "redirect"; location: string };

/** An app can throw anything, also a value that throws again when it is read. In onError, React would then give up the whole page. */
export function readErrorDigest(error: unknown): string | undefined {
  try {
    const digest = (error as { digest?: unknown } | null | undefined)?.digest;
    return typeof digest === "string" ? digest : undefined;
  } catch {
    return undefined;
  }
}

/** `trita-3`, `trita-3;not-found` or `trita-3;redirect;/login`. */
export function createRenderErrorDigest(number: number, meaning: RenderErrorMeaning | undefined): string {
  const digest = `trita-${number}`;
  if (meaning?.kind === "not-found") return `${digest};not-found`;
  if (meaning?.kind === "redirect") return `${digest};redirect;${meaning.location}`;
  return digest;
}

export function readRenderErrorMeaning(digest: unknown): RenderErrorMeaning | undefined {
  if (typeof digest !== "string" || !digest.startsWith("trita-")) return undefined;
  const [, kind, ...location] = digest.split(";");
  if (kind === "not-found") return { kind: "not-found" };
  // The URL may contain ";" itself.
  if (kind === "redirect" && location.length > 0) return { kind: "redirect", location: location.join(";") };
  return undefined;
}
