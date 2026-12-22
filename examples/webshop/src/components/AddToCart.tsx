"use client";

import { useActionState } from "react";
import { addToCart } from "@/lib/cart.functions";

export default function AddToCart({ productId }: { productId: string }) {
  const [state, formAction, isPending] = useActionState(addToCart, {
    quantity: 1,
  });
  return (
    <form action={formAction} className="add-to-cart">
      <input type="hidden" name="productId" value={productId} />
      <label>
        Quantity
        <input
          name="quantity"
          type="number"
          min={1}
          defaultValue={state.quantity}
          required
        />
      </label>
      <button disabled={isPending}>Add to cart</button>
      {state.error && <p role="alert">{state.error}</p>}
      {state.message && (
        <p role="status">
          {state.message} <a href="/cart">View cart</a>
        </p>
      )}
    </form>
  );
}
