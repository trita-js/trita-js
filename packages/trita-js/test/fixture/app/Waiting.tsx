"use client";

import { Suspense, use, useId, type ReactNode } from "react";

function Later({ text }: { text: Promise<string> }) {
  const id = useId();
  return <p id={id}>{use(text)}</p>;
}

/**
 * A client component with a slow <Suspense>: the text comes from the server as a promise and is only there
 * later. The page must not wait for it.
 */
export default function Waiting({ text, children }: { text: Promise<string>; children?: ReactNode }) {
  return (
    <div>
      {children}
      <Suspense fallback={<p>One moment</p>}>
        <Later text={text} />
      </Suspense>
    </div>
  );
}
