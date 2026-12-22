"use client";

import { parseServerComponent, ServerComponentError } from "trita-js/client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const WAIT_AFTER_TYPING_MILLISECONDS = 150;

/**
 * A GET form to the search page. With JavaScript it also shows the results while you type: the server component
 * SearchResults. The field is uncontrolled, so that what someone types before hydration stays.
 */
export default function SearchBox({
  searchPath,
  initialQuery = "",
  className = "",
}: {
  searchPath: string;
  initialQuery?: string;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsId = useId();
  const [query, setQuery] = useState(initialQuery);
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState<ReactNode>(null);

  // What someone typed before hydration.
  useEffect(() => {
    if (inputRef.current && inputRef.current.value !== initialQuery) setQuery(inputRef.current.value);
  }, [initialQuery]);

  // Not with blur: Safari gives a link no focus on a click, so the list would be gone before the click arrives.
  useEffect(() => {
    if (!isOpen) return;
    const closeOnPointerOutside = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnPointerOutside);
    return () => document.removeEventListener("pointerdown", closeOnPointerOutside);
  }, [isOpen]);

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (!isOpen || !trimmedQuery) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const url = `${searchPath}/results?q=${encodeURIComponent(trimmedQuery)}`;
        setResults(await parseServerComponent(await fetch(url, { signal: controller.signal })));
      } catch (error) {
        if (controller.signal.aborted) return;
        // After a deploy, the results no longer fit this page.
        if (error instanceof ServerComponentError && error.isFromOtherBuild) {
          location.assign(`${searchPath}?q=${encodeURIComponent(trimmedQuery)}`);
          return;
        }
        setResults(<p className="px-3 py-2">Search is not working right now. Press Enter for the search page.</p>);
      }
    }, WAIT_AFTER_TYPING_MILLISECONDS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen, searchPath]);

  const showResults = isOpen && query.trim() !== "" && results !== null;

  return (
    <div
      ref={containerRef}
      className={`lg:relative ${className}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setIsOpen(false);
          inputRef.current?.focus();
        }
      }}
      onBlur={(event) => {
        // relatedTarget is null on a click in Safari: the pointerdown above handles that.
        if (event.relatedTarget && !containerRef.current?.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <form action={searchPath} method="get" role="search">
        <label htmlFor={`${resultsId}-input`} className="sr-only">
          Search the docs
        </label>
        <input
          ref={inputRef}
          id={`${resultsId}-input`}
          type="search"
          name="q"
          defaultValue={initialQuery}
          placeholder="Search…"
          autoComplete="off"
          aria-controls={showResults ? resultsId : undefined}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setIsOpen(true);
            if (!event.currentTarget.value.trim()) setResults(null);
          }}
          onFocus={() => setIsOpen(true)}
          className="w-full rounded-md border border-zinc-500/40 bg-transparent px-3 py-1.5 placeholder:text-zinc-500"
        />
      </form>
      {showResults && (
        // Without top it is right below the field.
        <div
          id={resultsId}
          className="absolute left-4 z-10 mt-2 lg:right-0 lg:left-auto max-h-[70vh] w-[28rem] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-zinc-500/25 bg-white p-2 shadow-lg dark:bg-zinc-900"
        >
          {results}
        </div>
      )}
    </div>
  );
}
