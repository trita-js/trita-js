"use server";

import { notFound, redirect } from "trita-js/server";
import { getCart, saveCart } from "@/lib/cart";
import { getProduct } from "@/lib/products";

export interface AddToCartState {
  quantity: number;
  error?: string;
  message?: string;
}

export async function addToCart(
  _previous: AddToCartState,
  formData: FormData,
): Promise<AddToCartState> {
  const product = await getProduct(String(formData.get("productId")));
  if (!product) notFound();
  const quantity = Number(formData.get("quantity"));
  if (!Number.isInteger(quantity) || quantity < 1)
    return { quantity: 1, error: "Choose a quantity of 1 or more." };

  const cart = getCart();
  const quantityInCart = cart.get(product.id) ?? 0;
  if (quantityInCart + quantity > product.stock) {
    const alreadyInCart = quantityInCart
      ? `, and ${quantityInCart} already in your cart`
      : "";
    return {
      quantity,
      error: `We have ${product.stock} of these${alreadyInCart}.`,
    };
  }
  cart.set(product.id, quantityInCart + quantity);
  saveCart(cart);
  return { quantity: 1, message: "Added to your cart." };
}

/**
 * From the page with the cart. 0 removes the product. It redirects, because the
 * lines and the total on that page have to be new too.
 */
export async function changeQuantity(formData: FormData): Promise<void> {
  const product = await getProduct(String(formData.get("productId")));
  if (!product) notFound();
  const quantity = Number(formData.get("quantity"));
  const cart = getCart();
  if (Number.isInteger(quantity) && quantity > 0)
    cart.set(product.id, Math.min(quantity, product.stock));
  else cart.delete(product.id);
  saveCart(cart);
  redirect("/cart");
}
