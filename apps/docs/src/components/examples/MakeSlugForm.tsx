"use client";

import { useActionState } from "react";
import { MAXIMUM_TITLE_LENGTH, type MakeSlugState } from "@/components/examples/make-slug";
import { makeSlug } from "@/components/examples/make-slug.functions";

/** On the page about forms. */
export default function MakeSlugForm() {
  const [state, formAction, isPending] = useActionState(makeSlug, { title: "" } satisfies MakeSlugState);
  return (
    <form action={formAction} className="not-prose space-y-2 rounded-md border border-zinc-500/40 p-3 text-sm">
      <label htmlFor="make-slug-title" className="block font-medium">
        Title
      </label>
      <div className="flex gap-2">
        <input
          id="make-slug-title"
          name="title"
          defaultValue={state.title}
          maxLength={MAXIMUM_TITLE_LENGTH}
          aria-invalid={state.error ? true : undefined}
          aria-describedby="make-slug-result"
          className="min-w-0 flex-1 rounded-md border border-zinc-500/40 bg-transparent px-2 py-1"
          placeholder="One café, two crème brûlées"
        />
        <button disabled={isPending} className="rounded-md border border-zinc-500/40 px-3 py-1 font-medium hover:bg-zinc-500/10 disabled:opacity-50">
          {isPending ? "Working…" : "Make slug"}
        </button>
      </div>
      <p id="make-slug-result" aria-live="polite">
        {state.error && <span className="text-red-600 dark:text-red-400">{state.error}</span>}
        {state.slug && (
          <>
            Slug: <code className="font-mono">{state.slug}</code>
          </>
        )}
      </p>
    </form>
  );
}
