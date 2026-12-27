"use server";

import { redirect } from "trita-js/server";

const notes: string[] = [];

export async function getNotes(): Promise<string[]> {
  return notes;
}

/** Back to an anchor of the page itself, as after adding a comment. */
export async function addNote(formData: FormData): Promise<never> {
  notes.push(String(formData.get("note")));
  redirect("/notes#newest");
}

export async function goToThanks(): Promise<never> {
  redirect("/thanks", 303, { headers: { "Set-Cookie": "thanks=yes; Path=/" } });
}
