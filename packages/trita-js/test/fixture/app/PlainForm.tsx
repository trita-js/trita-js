"use client";

/** A plain form with a server function as its action: no useActionState, no state. */
export default function PlainForm({ action }: { action: (formData: FormData) => Promise<void> }) {
  return (
    <form action={action}>
      <input name="name" />
      <button>Remember</button>
    </form>
  );
}
