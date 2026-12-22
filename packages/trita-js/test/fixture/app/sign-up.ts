"use server";

import { redirect } from "trita-js/server";

/** For the form without JavaScript (SignUpForm): every kind of outcome once. */

export interface SignUpState {
  name: string;
  error: string | null;
  message: string | null;
  /** Counts the submissions: shows that the previous state goes along. */
  submitCount: number;
}

export async function signUp(previousState: SignUpState, formData: FormData): Promise<SignUpState> {
  const name = String(formData.get("name") ?? "").trim();
  const submitCount = previousState.submitCount + 1;
  if (name === "to-thanks") redirect("/thanks", 303, { headers: { "Set-Cookie": "thanks=yes; Path=/" } });
  if (!name) return { name, error: "empty", message: null, submitCount };
  return { name, error: null, message: `Welcome ${name}`, submitCount };
}

/** A second form on the same page, with a different function (getServerFunctionResult(subscribe)). */
export async function subscribe(previousState: SignUpState, formData: FormData): Promise<SignUpState> {
  const name = String(formData.get("name") ?? "").trim();
  const submitCount = previousState.submitCount + 1;
  if (!name) return { name, error: "no email", message: null, submitCount };
  return { name, error: null, message: `Subscribed ${name}`, submitCount };
}

/**
 * For a plain form (<form action={rememberName}>, without useActionState and without bound
 * values): React then sets $ACTION_ID_<id> instead of $ACTION_REF_. Returns nothing.
 */
export async function rememberName(formData: FormData): Promise<void> {
  if (!formData.get("name")) throw new Error("rememberName got no name");
}
