"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";

const SHOW_COPIED_MILLISECONDS = 2000;

/** Copies the <pre> before it. It reads the code from the page, so that the code does not go to the browser twice. */
export default function CopyButton() {
  const [copyCount, setCopyCount] = useState(0);
  const isCopied = copyCount > 0;

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setCopyCount(0), SHOW_COPIED_MILLISECONDS);
    return () => clearTimeout(timer);
  }, [copyCount, isCopied]);

  const copyCode = async (button: HTMLButtonElement) => {
    const code = button.parentElement!.querySelector("pre")!;
    try {
      await navigator.clipboard.writeText(code.textContent.trimEnd());
      setCopyCount((count) => count + 1);
    } catch {
      // Not allowed, or no HTTPS: select the code, so that the visitor can copy it.
      getSelection()?.selectAllChildren(code);
    }
  };

  return (
    <>
      <button
        type="button"
        aria-label="Copy code"
        title="Copy code"
        onClick={(event) => copyCode(event.currentTarget)}
        className="absolute top-2 right-2 rounded-md border border-zinc-500/40 bg-white p-1.5 text-zinc-600 transition-opacity group-hover/code:opacity-100 hover:text-zinc-950 focus-visible:opacity-100 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-white [@media(hover:hover)]:opacity-0 [@media(scripting:none)]:hidden"
      >
        <Icon>
          {isCopied ? (
            <path d="M4 12.5l5 5L20 6.5" />
          ) : (
            <>
              <rect x="9" y="9" width="12" height="12" rx="2" />
              <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
            </>
          )}
        </Icon>
      </button>
      <span role="status" className="sr-only">
        {isCopied && "Copied"}
      </span>
    </>
  );
}
