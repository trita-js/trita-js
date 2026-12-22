"use client";

import { useActionState } from "react";
import { setPrice } from "@/lib/prices.functions";

export default function PriceForm({
  productId,
  productName,
  price,
}: {
  productId: string;
  productName: string;
  price: string;
}) {
  const [state, formAction, isPending] = useActionState(setPrice, { price });
  return (
    <form action={formAction}>
      <input type="hidden" name="productId" value={productId} />
      <label>
        <span>{productName}</span>
        <input
          name="price"
          type="number"
          min={0.01}
          step={0.01}
          defaultValue={state.price}
          required
        />
      </label>
      <button disabled={isPending}>Save</button>
      {state.isSaved && <span role="status">Saved</span>}
      {state.error && <span role="alert">{state.error}</span>}
    </form>
  );
}
