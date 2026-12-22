"use client";

import { useState } from "react";

/** On the page about client components. */
export default function Counter({ start = 0 }: { start?: number }) {
  const [count, setCount] = useState(start);
  return (
    <button
      type="button"
      onClick={() => setCount((count) => count + 1)}
      className="rounded-md border border-zinc-500/40 px-3 py-1.5 font-medium not-prose hover:bg-zinc-500/10"
    >
      Count: {count}
    </button>
  );
}
