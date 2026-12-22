import { getRequestCookie, setResponseCookie } from "trita-js/server";
import { CART_COUNT_COOKIE } from "@/lib/cart-count-cookie";
import { getProduct, type Product } from "@/lib/products";

// The whole cart is in a cookie: no session and no database.
const CART_COOKIE = "cart";

/** The quantity per product id. */
export type Cart = Map<string, number>;

export interface CartLine {
  product: Product;
  quantity: number;
}

/**
 * From "wool-socks=2&compass=1". Anyone can change a cookie, so what is not a
 * quantity is left out.
 */
export function getCart(): Cart {
  const cart: Cart = new Map();
  const items = new URLSearchParams(getRequestCookie(CART_COOKIE) ?? "");
  for (const [id, value] of [...items].slice(0, 50)) {
    const quantity = Number(value);
    if (Number.isInteger(quantity) && quantity > 0 && quantity < 100)
      cart.set(id, quantity);
  }
  return cart;
}

export async function getCartLines(): Promise<CartLine[]> {
  const lines = await Promise.all(
    [...getCart()].map(async ([id, quantity]) => ({
      product: await getProduct(id),
      quantity,
    })),
  );
  // A product can be gone since it was added.
  return lines.filter((line): line is CartLine => line.product !== undefined);
}

export function saveCart(cart: Cart): void {
  const items = new URLSearchParams(
    [...cart].map(([id, quantity]) => [id, String(quantity)]),
  );
  const count = [...cart.values()].reduce((total, n) => total + n, 0);
  const options = { maxAgeSeconds: 2_592_000, sameSite: "Lax" } as const;
  setResponseCookie(CART_COOKIE, items.toString(), {
    ...options,
    httpOnly: true,
  });
  setResponseCookie(CART_COUNT_COOKIE, String(count), options);
}
