import { Writable } from "node:stream";
import { createElement, use, type ReactNode } from "react";
import { createFromReadableStream, getClientEntryUrl } from "@vitejs/plugin-rsc/ssr";
import type { ReactFormState } from "react-dom/client";
import { renderToPipeableStream, type PipeableStream } from "react-dom/server.node";
import {
  createPagePayloadPiece,
  PAGE_PAYLOAD_ATTRIBUTE,
  PAGE_PAYLOAD_GLOBAL,
  PAGE_SETTINGS_ELEMENT_ID,
  readErrorDigest,
  readRenderErrorMeaning,
  type PagePayloadPiece,
  type PageSettings,
  type RenderErrorMeaning,
} from "./client/shared-with-server.ts";
import { metaRefreshContent } from "./client/redirect-target.ts";
import { ServerUrlContext } from "./client/server-url-context.ts";
// Without extension: tsc does not rewrite a path with a query, and in the built package the file is dev-reload.js.
import devReloadScriptUrl from "./client/dev-reload?url";

/** React writes this in its last flush. We hold it back until the payload is complete. */
const DOCUMENT_END = "</body></html>";

/** With < escaped, the JSON cannot close the script or open a comment. */
const escapeJsonForScript = (json: string) => json.replace(/</g, "\\u003c");

const escapeAttribute = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

function metaForStreamedRenderError(meaning: RenderErrorMeaning, pageUrl: string): string {
  if (meaning.kind === "not-found") return `<meta name="robots" content="noindex">`;
  const content = metaRefreshContent(meaning.location, pageUrl);
  if (content === undefined) {
    console.error(`[trita] redirect() in a streamed part to a URL that is not http(s), ignored: ${meaning.location}`);
    return "";
  }
  return `<meta http-equiv="refresh" content="${escapeAttribute(content)}">`;
}

/**
 * React writes one flush as several pieces. If they are decoded one by one, React renders HTML in between, with only a
 * part of the children of a client component. The next tick comes after all pieces of the flush, and before a timer: a
 * later wait delays the shell of the first page, until a part that makes the page personal is ready.
 */
function joinPiecesOfOneFlush(stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const reader = stream.getReader();
  let nextPiece: ReturnType<typeof reader.read> | undefined;
  return new ReadableStream({
    async pull(controller) {
      const pieces: Uint8Array[] = [];
      let piece: Awaited<typeof nextPiece> = await (nextPiece ?? reader.read());
      while (piece && !piece.done) {
        pieces.push(piece.value);
        nextPiece = reader.read();
        piece = await Promise.race([nextPiece, new Promise<undefined>((resolve) => process.nextTick(resolve, undefined))]);
      }
      if (pieces.length > 0) controller.enqueue(Buffer.concat(pieces));
      if (piece?.done) controller.close();
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/**
 * The RSC stream of a page as HTML, with a copy of that stream in it for the browser to hydrate from. Resolves once
 * the shell is there, and rejects if the shell fails.
 */
export function renderHtml(
  rscStream: ReadableStream<Uint8Array>,
  payloadStream: ReadableStream<Uint8Array>,
  options: {
    signal: AbortSignal;
    settings: PageSettings;
    formState?: ReactFormState;
    onClientComponentError?: (error: unknown) => void;
    /** false: the page streams, whatever the shell turns out to be. */
    canRenderCompletely: boolean;
    /** Asked once the shell is ready. false: the rest streams. */
    rendersCompletelyAtShell: () => boolean;
  },
) {
  const settingsJson = escapeJsonForScript(JSON.stringify(options.settings));
  /** Decided at the shell. */
  let rendersCompletely: boolean | undefined;
  const payloadScript = (part: PagePayloadPiece) => {
    const partJson = escapeJsonForScript(JSON.stringify(part));
    return rendersCompletely
      ? `<script type="application/json" ${PAGE_PAYLOAD_ATTRIBUTE}>${partJson}</script>`
      : `<script>(self.${PAGE_PAYLOAD_GLOBAL}||=[]).push(${partJson})</script>`;
  };

  let tree: Promise<ReactNode> | undefined;
  function Root() {
    // Inside the render, so that the modulepreload hints for client components end up in the HTML.
    tree ??= createFromReadableStream<ReactNode>(joinPiecesOfOneFlush(rscStream));
    return use(tree);
  }
  // The same tree as in hydrateDocument(), so that useId() gives the same ids.
  const element = createElement(ServerUrlContext, { value: options.settings.url }, createElement(Root));

  return new Promise<{ htmlStream: ReadableStream<Uint8Array>; rendersCompletely: boolean }>((resolve, reject) => {
    const encoder = new TextEncoder();
    const htmlDecoder = new TextDecoder();
    let output!: ReadableStreamDefaultController<Uint8Array>;
    let stream!: PipeableStream;
    const payloadReader = payloadStream.getReader();
    /** React stopped its flush, and goes on at "drain". */
    let isReaderBehind = false;
    let htmlOfCurrentFlush = "";
    let hasSentShell = false;
    let heldBackDocumentEnd = "";
    let waitingPayloadParts: PagePayloadPiece[] = [];
    /** For after the current flush: the settings, and the <meta> of a streamed notFound() or redirect(). */
    let waitingHtml = `<script type="application/json" id="${PAGE_SETTINGS_ELEMENT_ID}">${settingsJson}</script>`;
    let isHtmlComplete = false;
    let isPayloadComplete = false;
    let isClosed = false;

    const send = (text: string) => {
      if (text && !isClosed) output.enqueue(encoder.encode(text));
    };
    const sendWaitingHtml = () => {
      if (!hasSentShell || !waitingHtml) return;
      send(waitingHtml);
      waitingHtml = "";
    };
    const sendWaitingPayload = () => {
      if (!hasSentShell || waitingPayloadParts.length === 0) return;
      send(waitingPayloadParts.map(payloadScript).join(""));
      waitingPayloadParts = [];
    };
    const closeWhenComplete = () => {
      if (!isHtmlComplete || !isPayloadComplete || isClosed) return;
      sendWaitingHtml();
      sendWaitingPayload();
      send(heldBackDocumentEnd);
      isClosed = true;
      output.close();
    };

    /** The visitor must not wait for the rest. Before the first byte, the response becomes the error page. */
    const giveUp = (error: unknown) => {
      reject(error);
      if (isClosed) return;
      isClosed = true;
      output.error(error);
      void payloadReader.cancel(error).catch(() => {});
    };

    const destination = Object.assign(
      new Writable({
        write(chunk: Uint8Array, _encoding, callback) {
          htmlOfCurrentFlush += htmlDecoder.decode(chunk, { stream: true });
          callback();
        },
        // React calls end() when everything has been sent.
        final(callback) {
          isHtmlComplete = true;
          closeWhenComplete();
          callback();
        },
        destroy(error, callback) {
          if (!isHtmlComplete) giveUp(error);
          callback(error);
        },
      }),
      {
        /** React calls this at the end of every flush (react-dom/server.node, flushBuffered). */
        flush() {
          let html = htmlOfCurrentFlush + htmlDecoder.decode();
          htmlOfCurrentFlush = "";
          if (html.endsWith(DOCUMENT_END)) {
            html = html.slice(0, -DOCUMENT_END.length);
            heldBackDocumentEnd = DOCUMENT_END;
          }
          send(html);
          hasSentShell = true;
          sendWaitingHtml();
          sendWaitingPayload();
        },
      },
    );

    // Node would hold back what comes after a write that waits, and flush() must see everything React wrote. So
    // every write is taken at once, and only its answer tells React that the reader is behind.
    const takeWrite = destination.write.bind(destination);
    destination.write = ((chunk: Uint8Array) => {
      takeWrite(chunk);
      isReaderBehind = (output.desiredSize ?? 1) <= 0;
      return !isReaderBehind;
    }) as typeof destination.write;

    const outputStream = new ReadableStream<Uint8Array>({
      start(controller) {
        output = controller;
      },
      pull() {
        if (!isReaderBehind) return;
        isReaderBehind = false;
        destination.emit("drain");
      },
      cancel(reason) {
        isClosed = true;
        stream.abort(reason);
        void payloadReader.cancel(reason).catch(() => {});
      },
    });

    // A flush of React is synchronous, so this only runs between two flushes.
    void (async () => {
      try {
        for (;;) {
          const { done, value } = await payloadReader.read();
          if (done) break;
          waitingPayloadParts.push(createPagePayloadPiece(value));
          if (!htmlOfCurrentFlush) sendWaitingPayload();
        }
      } catch {
        // The render was aborted: the HTML stops as well.
      }
      isPayloadComplete = true;
      closeWhenComplete();
    })();

    const bootstrapModules = [getClientEntryUrl()];
    if (import.meta.env.DEV) bootstrapModules.push(devReloadScriptUrl);

    let isShellReady = false;
    let isAllReady = false;
    let isSending = false;
    const startSending = () => {
      if (isSending) return;
      isSending = true;
      stream.pipe(destination);
      resolve({ htmlStream: outputStream, rendersCompletely: rendersCompletely! });
    };
    stream = renderToPipeableStream(element, {
      formState: options.formState,
      bootstrapModules,
      // Above this size, React reveals a finished <Suspense> part with an inline script, also when the page waited
      // for everything. A Content Security Policy would block that script, and without JavaScript the part stays hidden.
      progressiveChunkSize: options.canRenderCompletely ? Infinity : undefined,
      onShellReady() {
        isShellReady = true;
        rendersCompletely = options.rendersCompletelyAtShell();
        if (!rendersCompletely || isAllReady) startSending();
      },
      onAllReady() {
        isAllReady = true;
        if (rendersCompletely) startSending();
      },
      onShellError(error) {
        reject(error);
      },
      onError(error, errorInfo) {
        if (options.signal.aborted) return;
        // React names the component of an error in one part. Without one it stops the whole page, and says so nowhere
        // else: onAllReady never comes, or the document ends without its content.
        const hasReactGivenUp = isShellReady && !errorInfo.componentStack;
        if (isClosed) return hasReactGivenUp ? giveUp(error) : undefined;
        // An error with a digest was already reported in the rsc environment.
        const digest = readErrorDigest(error);
        const meaning = readRenderErrorMeaning(digest);
        if (meaning) {
          // In the shell this goes nowhere: the shell fails, and the response gets the real status.
          waitingHtml += metaForStreamedRenderError(meaning, options.settings.url);
          if (!htmlOfCurrentFlush) sendWaitingHtml();
        }
        if (!digest) options.onClientComponentError?.(error);
        if (hasReactGivenUp) giveUp(error);
      },
    });
    if (options.signal.aborted) stream.abort(options.signal.reason);
    else options.signal.addEventListener("abort", () => stream.abort(options.signal.reason), { once: true });
  });
}

let reactInlineScriptsOfCompletePage: Promise<string[]> | undefined;

/**
 * The same for every page of one React version, so a Content Security Policy can allow them by hash. React adds one
 * to a page with a form whose action is a function in the browser.
 */
export const readReactInlineScriptsOfCompletePage = (): Promise<string[]> =>
  (reactInlineScriptsOfCompletePage ??= new Promise((resolve, reject) => {
    let html = "";
    const destination = new Writable({
      write(chunk: Uint8Array, _encoding, callback) {
        html += Buffer.from(chunk).toString();
        callback();
      },
      final(callback) {
        resolve([...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!));
        callback();
      },
    });
    const stream = renderToPipeableStream(createElement("form", { action: () => {} }), {
      onAllReady: () => stream.pipe(destination),
      onShellError: reject,
    });
  }));
