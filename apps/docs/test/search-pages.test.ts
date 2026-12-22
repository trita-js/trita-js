import { describe, expect, test } from "vitest";
import type { DocsPage, MdxPage } from "@/content/navigation";
import type { SearchSection } from "../mdx/rehype-export-search-sections";
import { normalize, searchPages, searchTerms, type SnippetPart } from "@/lib/search-pages";

/** A page as an MDX module delivers it, with only what the search uses. */
function page(path: string, title: string, searchSections: SearchSection[]): DocsPage {
  const mdxPage: MdxPage = { default: () => null, title, description: "", headings: [], searchSections, differsPerBase: false };
  return { path, pathsByBase: { hono: path, fetch: path }, isIndexedPerBase: false, page: mdxPage };
}

const pages = [
  page("/", "What is Trita.js", [
    { id: "", heading: "", text: "Trita.js is a fullstack React framework on Hono and Vite." },
    { id: "principles", heading: "Principles", text: "Close to the platform. Data per component." },
  ]),
  page("/caching", "Caching", [
    { id: "", heading: "", text: "Two layers: data and pages." },
    { id: "data-cacheresult", heading: "Data: cacheResult()", text: "How long something is kept is said by the data itself. Tags are always reported." },
  ]),
  page("/client-components", "Client components", [
    { id: "props", heading: "Props", text: "Props travel as RSC: also Date, Map and Set. A café." },
  ]),
];

/** The snippet as text, with [brackets] around what is marked. */
const snippetText = (snippet: SnippetPart[]) => snippet.map((part) => (part.isMatch ? `[${part.text}]` : part.text)).join("");

describe("searchPages()", () => {
  test("a term in the text: the page with the anchor of the heading, and a snippet with the hit marked", () => {
    const [hit, ...rest] = searchPages(pages, "platform");
    expect(rest).toEqual([]);
    expect(hit).toMatchObject({ href: "/#principles", pageTitle: "What is Trita.js", heading: "Principles" });
    expect(snippetText(hit!.snippet)).toBe("Close to the [platform]. Data per component.");
  });

  test("the introduction (without a heading) links to the page itself", () => {
    expect(searchPages(pages, "fullstack").map((hit) => hit.href)).toEqual(["/"]);
  });

  test("every term must occur, in the title, heading or text together", () => {
    expect(searchPages(pages, "caching tags").map((hit) => hit.href)).toEqual(["/caching#data-cacheresult"]);
    expect(searchPages(pages, "caching client")).toEqual([]);
  });

  test("a term in the heading weighs more than in the text; with an equal score, the order of the navigation", () => {
    // "data" is in a heading on /caching; elsewhere once in the text, and / comes first in the navigation.
    expect(searchPages(pages, "data").map((hit) => hit.href)).toEqual([
      "/caching#data-cacheresult",
      "/#principles",
      "/caching",
    ]);
  });

  test("a term in the title of the page weighs the most", () => {
    expect(searchPages(pages, "props")[0]?.href).toBe("/client-components#props");
    expect(searchPages(pages, "client").map((hit) => hit.href)).toEqual(["/client-components#props"]);
  });

  test("capitals and accents do not matter, and the snippet shows the real text", () => {
    const [hit] = searchPages(pages, "CAFE");
    expect(snippetText(hit!.snippet)).toContain("[café]");
  });

  test("an empty search query or only spaces: nothing", () => {
    expect(searchPages(pages, "")).toEqual([]);
    expect(searchPages(pages, "   ")).toEqual([]);
  });

  test("limit", () => {
    expect(searchPages(pages, "a", 2)).toHaveLength(2);
  });

  test("a long text: the snippet starts and ends on a word boundary, with …", () => {
    const longText = `${"word ".repeat(30)}match ${"word ".repeat(40)}`.trim();
    const [hit] = searchPages([page("/long", "Long", [{ id: "", heading: "", text: longText }])], "match");
    const text = snippetText(hit!.snippet);
    expect(text).toMatch(/^…word .* \[match\] word .* word…$/);
  });
});

describe("searchTerms() and normalize()", () => {
  test("terms: normalized, without duplicates, at most eight", () => {
    expect(searchTerms("  Café  cafe CACHE ")).toEqual(["cafe", "cache"]);
    expect(searchTerms("a b c d e f g h i j")).toHaveLength(8);
  });

  test("normalize keeps the length the same, so that positions are correct", () => {
    for (const text of ["Café", "İstanbul", "ß", "naïve 😀"]) expect(normalize(text)).toHaveLength(text.length);
  });
});
