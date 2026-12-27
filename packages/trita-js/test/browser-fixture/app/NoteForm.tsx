"use client";

import { useFormStatus } from "react-dom";

function SubmitButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending}>{pending ? "Adding…" : "Add"}</button>;
}

export default function NoteForm({ action }: { action: (formData: FormData) => Promise<never> }) {
  return (
    <form action={action}>
      <input name="note" />
      <SubmitButton />
    </form>
  );
}
