"use client";

import { useState } from "react";
import ErrorBoundary from "@/components/examples/ErrorBoundary";

function BreakablePart({ name }: { name: string }) {
  const [count, setCount] = useState(0);
  const [broken, setBroken] = useState(false);
  // During rendering: an error boundary does not catch one from an event handler.
  if (broken) throw new Error(`${name}: broken on purpose, for the example`);
  return (
    <div className="rounded-md border border-zinc-500/40 px-3 py-2 text-sm">
      <p className="font-medium">{name}</p>
      <div className="mt-2 flex gap-3">
        <button type="button" onClick={() => setCount((count) => count + 1)} className="underline">
          Count: {count}
        </button>
        <button type="button" onClick={() => setBroken(true)} className="underline">
          Make it fail
        </button>
      </div>
    </div>
  );
}

function GuardedPart({ name }: { name: string }) {
  // Another key makes React start the boundary again, without its error.
  const [attempt, setAttempt] = useState(0);
  return (
    <ErrorBoundary
      key={attempt}
      fallback={
        <div role="alert" className="rounded-md border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm">
          <p className="font-medium">{name} could not render.</p>
          <p className="mt-1 text-zinc-600 dark:text-zinc-400">The error is in the console.</p>
          <button type="button" onClick={() => setAttempt((attempt) => attempt + 1)} className="mt-2 underline">
            Try again
          </button>
        </div>
      }
    >
      <BreakablePart name={name} />
    </ErrorBoundary>
  );
}

/** On the page about errors. */
export default function ErrorBoundaryExample() {
  return (
    <div className="not-prose grid gap-3 sm:grid-cols-2">
      <GuardedPart name="Part A" />
      <GuardedPart name="Part B" />
    </div>
  );
}
