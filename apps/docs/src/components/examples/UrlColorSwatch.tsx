"use client";

import { useUrl } from "trita-js/client";
import { COLORS, colorFromUrl } from "@/components/examples/url-colors";

/** On the page about the URL, next to UrlColorPicker. They share nothing but the URL. */
export default function UrlColorSwatch() {
  const color = colorFromUrl(useUrl());
  return (
    <div className="not-prose flex items-center gap-3 text-sm">
      <span className={`size-8 rounded-md ${COLORS[color]}`} />
      <span>
        Another component reads <code>?color=</code>: <strong>{color}</strong>
      </span>
    </div>
  );
}
