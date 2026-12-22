import { createElement, use, type ReactNode } from "react";
import { hydrateRoot, type ReactFormState } from "react-dom/client";
import { createFromReadableStream } from "@vitejs/plugin-rsc/browser";
import {
  PAGE_PAYLOAD_ATTRIBUTE,
  PAGE_PAYLOAD_GLOBAL,
  PAGE_SETTINGS_ELEMENT_ID,
  PAGE_SETTINGS_GLOBAL,
  readPagePayloadPiece,
  readRenderErrorMeaning,
  type PagePayloadPiece,
} from "./shared-with-server.ts";
import { readPageSettings } from "./page-settings.ts";
import { ServerUrlContext } from "./server-url-context.ts";
import { readRedirectTarget } from "./redirect-target.ts";

declare global {
  interface Window {
    [PAGE_PAYLOAD_GLOBAL]?: { push(piece: PagePayloadPiece): unknown };
  }
}

const whenDocumentIsParsed = () =>
  document.readyState === "loading"
    ? new Promise<void>((resolve) => document.addEventListener("DOMContentLoaded", () => resolve(), { once: true }))
    : Promise.resolve();

/**
 * The pieces of a page that streams are in an array, and later ones come in through our own push(). A page that
 * rendered completely has JSON blocks. The last piece comes before the end of the document.
 */
function readPagePayload(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      const piecesSoFar = window[PAGE_PAYLOAD_GLOBAL];
      if (Array.isArray(piecesSoFar)) for (const piece of piecesSoFar as PagePayloadPiece[]) controller.enqueue(readPagePayloadPiece(piece));
      window[PAGE_PAYLOAD_GLOBAL] = { push: (piece) => controller.enqueue(readPagePayloadPiece(piece)) };
      void whenDocumentIsParsed().then(() => {
        for (const block of document.querySelectorAll(`script[${PAGE_PAYLOAD_ATTRIBUTE}]`)) {
          controller.enqueue(readPagePayloadPiece(JSON.parse(block.textContent!) as PagePayloadPiece));
        }
        controller.close();
      });
    },
  });
}

let isRedirecting = false;

/** For a part that streamed after the status was sent. Returns whether the error was a notFound() or redirect(). */
function handleRenderErrorMeaning(error: unknown): boolean {
  const meaning = readRenderErrorMeaning((error as { digest?: unknown } | null)?.digest);
  if (!meaning) return false;
  if (meaning.kind === "redirect") {
    const target = readRedirectTarget(meaning.location, document.baseURI);
    if (!isRedirecting && target) {
      isRedirecting = true;
      // As with a real redirect, back does not return here.
      location.replace(target);
    }
    return true;
  }
  // The <meta> in the HTML is in the body, and disappears when React empties the page.
  if (!document.head.querySelector('meta[name="robots"][content~="noindex"]')) {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.append(meta);
    console.warn("[trita] notFound() in a streamed part: the page was already sent with status 200.");
  }
  return true;
}

/** The same tree as in renderHtml() (entry.ssr.tsx), so that useId() gives the same ids. */
export async function hydrateDocument() {
  // This module may run before the browser has read the settings.
  if (!window[PAGE_SETTINGS_GLOBAL] && !document.getElementById(PAGE_SETTINGS_ELEMENT_ID)) await whenDocumentIsParsed();
  const settings = readPageSettings();
  const tree = createFromReadableStream<ReactNode>(readPagePayload());
  const formState =
    settings.formState === undefined
      ? null
      : await createFromReadableStream<ReactFormState>(new Response(settings.formState).body!);
  function Root() {
    return use(tree);
  }
  hydrateRoot(document, createElement(ServerUrlContext, { value: settings.url }, createElement(Root)), {
    formState,
    // React shows the fallback, but a redirect still has to happen.
    onCaughtError(error) {
      if (!handleRenderErrorMeaning(error)) console.error(error);
    },
    // React empties the page.
    onUncaughtError(error) {
      if (!handleRenderErrorMeaning(error)) reportError(error);
    },
    // The server could not finish a <Suspense> part; React renders it again here.
    onRecoverableError(error) {
      if (!handleRenderErrorMeaning(error)) console.warn("[trita] hydration:", error);
    },
  });
}
