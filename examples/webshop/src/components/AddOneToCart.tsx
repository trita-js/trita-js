"use client";

import { useActionState } from "react";
import { addToCart } from "@/lib/cart.functions";

export default function AddOneToCart({
  productId,
  productName,
}: {
  productId: string;
  productName: string;
}) {
  const [state, formAction, isPending] = useActionState(addToCart, {
    quantity: 1,
  });
  return (
    <form action={formAction}>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="quantity" value={1} />
      <button disabled={isPending} aria-label={`Add ${productName} to cart`}>
        Add to cart
      </button>
      {state.message && <span role="status">Added</span>}
      {state.error && <span role="alert">{state.error}</span>}
    </form>
  );
}
