import { addCacheTags, limitCacheLifetime } from "trita-js/server";
import { cacheResult, invalidateTags } from "@/lib/cache";

export const CATEGORIES = [
  "clothing",
  "carrying",
  "camping",
  "navigation",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Product {
  id: string;
  name: string;
  description: string;
  category: Category;
  priceInCents: number;
  stock: number;
}

// This takes the place of a database. A restart brings the old prices back.
const products: Product[] = [
  {
    id: "trail-boots",
    name: "Trail boots",
    description:
      "Leather boots with a deep tread. Stiff on the first day, and yours after a week.",
    category: "clothing",
    priceInCents: 14900,
    stock: 6,
  },
  {
    id: "wool-socks",
    name: "Wool socks",
    description:
      "Merino wool with a padded heel. Warm when wet, and dry before breakfast.",
    category: "clothing",
    priceInCents: 1800,
    stock: 40,
  },
  {
    id: "day-pack",
    name: "Day pack",
    description:
      "Room for 24 liters: lunch, a rain jacket and a book. The belt takes the weight off your shoulders.",
    category: "carrying",
    priceInCents: 8900,
    stock: 9,
  },
  {
    id: "steel-bottle",
    name: "Steel bottle",
    description:
      "Three quarters of a liter in a double wall. Tea stays hot until the summit.",
    category: "carrying",
    priceInCents: 2450,
    stock: 25,
  },
  {
    id: "two-person-tent",
    name: "Two-person tent",
    description:
      "Stands in five minutes and weighs less than two kilos. Good friends only.",
    category: "camping",
    priceInCents: 24900,
    stock: 3,
  },
  {
    id: "headlamp",
    name: "Headlamp",
    description:
      "Three hundred lumens for the path, and a red light for reading in the tent.",
    category: "camping",
    priceInCents: 3900,
    stock: 14,
  },
  {
    id: "trail-map",
    name: "Trail map",
    description:
      "Every marked trail in the region on one waterproof sheet. Never needs charging.",
    category: "navigation",
    priceInCents: 1450,
    stock: 30,
  },
  {
    id: "compass",
    name: "Compass",
    description:
      "A brass compass that points north, also where your phone has given up.",
    category: "navigation",
    priceInCents: 3200,
    stock: 11,
  },
];

export const isCategory = (value: string): value is Category =>
  CATEGORIES.some((category) => category === value);

const wait = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export const getProducts = cacheResult(
  async (category: Category | null): Promise<Product[]> => {
    await wait(100);
    limitCacheLifetime({ maxAgeSeconds: 300 });
    addCacheTags(["products"]);
    return products.filter(
      (product) => !category || product.category === category,
    );
  },
  { keyPrefix: "products" },
);

export const getProduct = cacheResult(
  async (id: string): Promise<Product | undefined> => {
    await wait(100);
    limitCacheLifetime({ maxAgeSeconds: 300 });
    addCacheTags([`product:${id}`]);
    return products.find((product) => product.id === id);
  },
  { keyPrefix: "product" },
);

/** Slow, and different for every cart: the page streams it, without a cache. */
export async function getRecommendations(
  excludedIds: string[],
): Promise<Product[]> {
  await wait(700);
  return products
    .filter((product) => !excludedIds.includes(product.id))
    .sort((a, b) => a.priceInCents - b.priceInCents)
    .slice(0, 4);
}

export async function savePrice(
  id: string,
  priceInCents: number,
): Promise<void> {
  const product = products.find((product) => product.id === id);
  if (!product) throw new Error(`There is no product ${id}`);
  product.priceInCents = priceInCents;
  // In this order: the other way around, the old price can get cached again.
  await invalidateTags([`product:${id}`, "products"]);
}
