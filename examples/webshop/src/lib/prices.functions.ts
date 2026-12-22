"use server";

import { notFound } from "trita-js/server";
import { getProduct, savePrice } from "@/lib/products";

export interface SetPriceState {
  price: string;
  error?: string;
  isSaved?: boolean;
}

// Anyone can call this, as this example has no accounts. In a real shop, check
// here who calls: a check on the page is not enough.
export async function setPrice(
  _previous: SetPriceState,
  formData: FormData,
): Promise<SetPriceState> {
  const product = await getProduct(String(formData.get("productId")));
  if (!product) notFound();
  const price = String(formData.get("price"));
  const priceInCents = Math.round(Number(price) * 100);
  if (!(priceInCents > 0 && priceInCents <= 1_000_000))
    return { price, error: "Enter a price between 0.01 and 10000." };
  await savePrice(product.id, priceInCents);
  return { price: (priceInCents / 100).toFixed(2), isSaved: true };
}
