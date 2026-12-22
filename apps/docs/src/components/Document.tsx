import type { ReactNode } from "react";
import { preload } from "react-dom";
import { addCspHashOfText } from "trita-js/server";
import { getRequestUrl } from "trita-js/url";
import inter from "@/assets/fonts/inter.woff2";
import { publicOrigin } from "@/lib/search-engines";
import { SITE_NAME } from "@/lib/site-name";
import { SPECULATION_RULES } from "@/lib/speculation-rules";
import { THEME_SCRIPT } from "@/lib/theme-script";
import "@/assets/styles.css";

const VIEW_TRANSITIONS =
  "@view-transition{navigation:auto}@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}";

/** The HTML around every page. */
export default function Document({
  title,
  description,
  canonicalPath,
  hideFromSearchEngines = false,
  children,
}: {
  title: string;
  description?: string;
  /** Without a query. Leave it out for a page that has no address of its own, such as the 404. */
  canonicalPath?: string;
  hideFromSearchEngines?: boolean;
  children: ReactNode;
}) {
  const canonicalUrl = canonicalPath === undefined ? undefined : publicOrigin(getRequestUrl().href) + canonicalPath;
  preload(inter, { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  addCspHashOfText("script-src", SPECULATION_RULES);
  addCspHashOfText("script-src", THEME_SCRIPT);
  return (
    // suppressHydrationWarning: THEME_SCRIPT adds data-theme before React is there.
    <html lang="en" className="scheme-light-dark" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
        <script>{THEME_SCRIPT}</script>
        {/* The PNGs of the manifest and of Apple are made from icon-sources/. The colors are those of <body>. */}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#09090b" />
        {description && <meta name="description" content={description} />}
        {hideFromSearchEngines && <meta name="robots" content="noindex" />}
        {canonicalUrl && <link rel="canonical" href={canonicalUrl} />}
        {/* A view transition shows the first paint of the new page: wait with that until the content is there. */}
        <link rel="expect" href="#content" blocking="render" />
        {/* Not in styles.css: Chrome looks for this rule before a stylesheet that it has to revalidate is there. */}
        <style>{VIEW_TRANSITIONS}</style>
        <script type="speculationrules">{SPECULATION_RULES}</script>
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:locale" content="en_US" />
        <meta property="og:title" content={title} />
        {description && <meta property="og:description" content={description} />}
        {canonicalUrl && <meta property="og:url" content={canonicalUrl} />}
      </head>
      <body className="bg-white font-sans leading-relaxed text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">{children}</body>
    </html>
  );
}
