"use client";

import { parseServerComponent } from "trita-js/client";
import { useState, type ReactNode } from "react";

/**
 * A client component. Imports trita-js/client, like CarOverview: that once pulled @vitejs/plugin-rsc/browser
 * into the ssr environment, and then the first request after a start gave a 500.
 */
export default function Counter({ start }: { start: number }) {
  const [count, setCount] = useState(start);
  const [part, setPart] = useState<ReactNode>(null);
  return (
    <div>
      <button type="button" onClick={() => setCount(count + 1)}>
        Counter {count}
      </button>
      <button type="button" onClick={async () => setPart(await parseServerComponent(await fetch(`/part?n=${count}`)))}>
        Fetch part
      </button>
      {part}
    </div>
  );
}
