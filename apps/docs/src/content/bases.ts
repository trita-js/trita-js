/** What the app of the reader runs on. Every page of the docs has an address per base: /hono/… and /fetch/…. */
export const BASES = [
  { base: "hono", name: "Hono" },
  { base: "fetch", name: "fetch" },
] as const;

export type Base = (typeof BASES)[number]["base"];

export const isBase = (value: unknown): value is Base => BASES.some(({ base }) => base === value);
