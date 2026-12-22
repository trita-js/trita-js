"use client";

import { useActionState } from "react";
import type { SignUpState } from "./sign-up.ts";

/** A form with useActionState and a server function as a prop: also works without JavaScript. */
export default function SignUpForm({
  action,
}: {
  action: (state: SignUpState, formData: FormData) => Promise<SignUpState>;
}) {
  const [state, formAction] = useActionState(action, { name: "", error: null, message: null, submitCount: 0 });
  return (
    <form action={formAction}>
      <input name="name" defaultValue={state.name} />
      <button>Sign up</button>
      <p>Error: {state.error ?? "none"}</p>
      <p>Message: {state.message ?? "none"}</p>
      <p>Submitted: {state.submitCount}</p>
    </form>
  );
}
