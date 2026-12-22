"use client";

import { Suspense } from "react";

function Thrower(): never {
  throw new Error("broken in a client component");
}

/** A client component that fails during SSR: in the shell, or in a <Suspense> (then the browser renders that part again). */
export default function Breaks({ where }: { where: "shell" | "suspense" }) {
  if (where === "shell") return <Thrower />;
  return (
    <div>
      <p>This part works</p>
      <Suspense fallback={<p>One moment</p>}>
        <Thrower />
      </Suspense>
    </div>
  );
}
