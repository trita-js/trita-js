/** The colors of the example on the Reading the URL page, and which one is in ?color=. */
export const COLORS = {
  red: "bg-red-500",
  green: "bg-green-600",
  blue: "bg-blue-600",
} as const;

export type ColorName = keyof typeof COLORS;

/** The color from the URL; a missing or unknown value becomes blue. */
export function colorFromUrl(url: URL): ColorName {
  const value = url.searchParams.get("color");
  return value !== null && Object.hasOwn(COLORS, value) ? (value as ColorName) : "blue";
}
