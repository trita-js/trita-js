import type { DocsPage } from "@/content/navigation";

export const MAXIMUM_QUERY_LENGTH = 100;
const MAXIMUM_TERMS = 8;
const SNIPPET_CHARACTERS_BEFORE = 60;
const SNIPPET_CHARACTERS_AFTER = 120;

export interface SnippetPart {
  text: string;
  isMatch: boolean;
}

export interface SearchHit {
  /** The link: the path of the page, with `#id` if the hit is under a heading. */
  href: string;
  pageTitle: string;
  /** "" for the introduction of the page. */
  heading: string;
  /** The text around the first hit, or the start of the text if only the title or the heading matched. */
  snippet: SnippetPart[];
}

/** Lowercase and without accents, with the same length: a position in the result is also one in the text. */
export function normalize(text: string): string {
  let result = "";
  for (const character of text) {
    const plain = character.normalize("NFD").replace(/\p{Mark}/gu, "").toLowerCase();
    result += plain.length === character.length ? plain : character;
  }
  return result;
}

export function searchTerms(query: string): string[] {
  const words = normalize(query.slice(0, MAXIMUM_QUERY_LENGTH)).split(/\s+/).filter(Boolean);
  return [...new Set(words)].slice(0, MAXIMUM_TERMS);
}

function countOccurrences(text: string, term: string): number {
  let count = 0;
  for (let index = text.indexOf(term); index !== -1; index = text.indexOf(term, index + term.length)) count++;
  return count;
}

/** With two at the same place, the longest. */
function nextMatch(normalizedText: string, terms: string[], from: number, end: number) {
  let best: { index: number; length: number } | undefined;
  for (const term of terms) {
    const index = normalizedText.indexOf(term, from);
    if (index === -1 || index + term.length > end) continue;
    if (!best || index < best.index || (index === best.index && term.length > best.length)) {
      best = { index, length: term.length };
    }
  }
  return best;
}

function makeSnippet(text: string, terms: string[]): SnippetPart[] {
  const normalizedText = normalize(text);
  const firstMatch = Math.min(...terms.map((term) => normalizedText.indexOf(term)).filter((index) => index !== -1));
  const center = Number.isFinite(firstMatch) ? firstMatch : 0;

  let start = Math.max(0, center - SNIPPET_CHARACTERS_BEFORE);
  let end = Math.min(text.length, center + SNIPPET_CHARACTERS_AFTER);
  // Start and end on a word boundary, not in the middle of a word.
  const spaceAfterStart = text.indexOf(" ", start);
  if (start > 0 && spaceAfterStart !== -1 && spaceAfterStart < center) start = spaceAfterStart + 1;
  if (end < text.length) end = text.lastIndexOf(" ", end) > center ? text.lastIndexOf(" ", end) : end;

  const parts: SnippetPart[] = [];
  if (start > 0) parts.push({ text: "…", isMatch: false });
  let position = start;
  while (position < end) {
    const next = nextMatch(normalizedText, terms, position, end);
    if (!next) {
      parts.push({ text: text.slice(position, end), isMatch: false });
      break;
    }
    if (next.index > position) parts.push({ text: text.slice(position, next.index), isMatch: false });
    parts.push({ text: text.slice(next.index, next.index + next.length), isMatch: true });
    position = next.index + next.length;
  }
  if (end < text.length) parts.push({ text: "…", isMatch: false });
  return parts;
}

/**
 * Finds the sections in which every term occurs: in the title of the page, the heading or the text. A term in the title
 * weighs the most, then in the heading. Without an index: there are only a few hundred sections.
 */
export function searchPages(pages: DocsPage[], query: string, limit = 20): SearchHit[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];

  const scored: { hit: SearchHit; score: number; order: number }[] = [];
  for (const [pageIndex, { path, page }] of pages.entries()) {
    const pageTitle = normalize(page.title);
    for (const [sectionIndex, section] of page.searchSections.entries()) {
      const heading = normalize(section.heading);
      const text = normalize(section.text);
      let score = 0;
      let everyTermFound = true;
      for (const term of terms) {
        const inTitle = pageTitle.includes(term);
        const inHeading = heading.includes(term);
        const inText = countOccurrences(text, term);
        if (!inTitle && !inHeading && inText === 0) {
          everyTermFound = false;
          break;
        }
        score += (inTitle ? 10 : 0) + (inHeading ? 5 : 0) + Math.min(inText, 5);
      }
      if (!everyTermFound) continue;
      scored.push({
        hit: {
          href: section.id ? `${path}#${section.id}` : path,
          pageTitle: page.title,
          heading: section.heading,
          snippet: makeSnippet(section.text, terms),
        },
        score,
        order: pageIndex * 1000 + sectionIndex,
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ hit }) => hit);
}
