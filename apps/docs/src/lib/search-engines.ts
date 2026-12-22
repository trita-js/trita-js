import { BASES } from "@/content/bases";
import { allDocs, canonicalPathOf } from "@/content/navigation";
import { SITE_NAME } from "@/lib/site-name";

/** PUBLIC_URL in production: the Host of a request says where the request went, not what the address of the site is. */
export function publicOrigin(requestUrl: string): string {
  const configured = process.env.PUBLIC_URL;
  return configured ? new URL(configured).origin : new URL(requestUrl).origin;
}

/** JSON-LD for the start page: the name that a search engine shows above a result. */
export function websiteStructuredData(origin: string): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: "trita-js",
    url: `${origin}/`,
  });
}

/** The search page itself is not here: a search engine has to fetch it to see its noindex. */
export function robotsTxt(origin: string): string {
  return ["User-agent: *", ...BASES.map(({ base }) => `Disallow: /${base}/search/results`), "", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
}

const escapeXml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");

/** Without <lastmod>: a build does not know which page changed, and a wrong date is worse than none. */
export function sitemapXml(origin: string): string {
  const paths = new Set(["/", ...allDocs.flatMap((docs) => docs.pages.map(canonicalPathOf))]);
  const urls = [...paths].map((path) => `  <url><loc>${escapeXml(origin + path)}</loc></url>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}
