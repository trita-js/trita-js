"use client";

import { useUrl } from "trita-js/client";
import { COLORS, colorFromUrl, type ColorName } from "@/components/examples/url-colors";

/** On the page about the URL. */
export default function UrlColorPicker() {
  const url = useUrl();
  const current = colorFromUrl(url);
  return (
    <div className="not-prose flex flex-wrap gap-2" aria-label="Pick a color">
      {(Object.keys(COLORS) as ColorName[]).map((color) => {
        const next = new URL(url);
        next.searchParams.set("color", color);
        next.hash = "the-url-as-state";
        return (
          <a
            key={color}
            href={next.search + next.hash}
            aria-current={color === current ? "true" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // new tab
              event.preventDefault();
              history.pushState(null, "", next);
            }}
            className="rounded-md border border-zinc-500/40 px-3 py-1.5 text-sm font-medium hover:bg-zinc-500/10 aria-[current=true]:border-current"
          >
            {color}
          </a>
        );
      })}
    </div>
  );
}
