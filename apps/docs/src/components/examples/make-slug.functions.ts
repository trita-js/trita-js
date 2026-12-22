"use server";

import { MAXIMUM_TITLE_LENGTH, type MakeSlugState } from "@/components/examples/make-slug";

export async function makeSlug(_previousState: MakeSlugState, formData: FormData): Promise<MakeSlugState> {
  const value = formData.get("title");
  const title = typeof value === "string" ? value.trim() : "";
  if (!title) return { title, error: "Enter a title." };
  if (title.length > MAXIMUM_TITLE_LENGTH) {
    return { title: title.slice(0, MAXIMUM_TITLE_LENGTH), error: `At most ${MAXIMUM_TITLE_LENGTH} characters.` };
  }
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents: é becomes e
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) return { title, error: "No letter or digit is left of that." };
  return { title, slug };
}
