/** The browser renders a page of this site ahead of time when someone hovers over its link, or presses it. */
export const SPECULATION_RULES = JSON.stringify({
  prerender: [{ where: { href_matches: "/*" }, eagerness: "moderate" }],
});
