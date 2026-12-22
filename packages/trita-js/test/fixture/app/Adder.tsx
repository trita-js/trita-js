"use client";

import { useState } from "react";
import { goToThanks } from "./functions.ts";

/**
 * A client component with server functions in both ways: add as a prop (goes along as a reference in
 * the payload of the page), goToThanks imported directly (the Vite plugin turns it into a call).
 */
export default function Adder({ add }: { add: (a: number, b: number) => Promise<number> }) {
  const [sum, setSum] = useState<number | null>(null);
  return (
    <div>
      <button type="button" onClick={async () => setSum(await add(2, 3))}>
        Add
      </button>
      <output>{sum ?? "nothing yet"}</output>
      <button type="button" onClick={() => goToThanks()}>
        To thanks
      </button>
    </div>
  );
}
