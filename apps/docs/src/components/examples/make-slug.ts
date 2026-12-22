// Not in make-slug.functions.ts: a "use server" file may only export async functions.

export interface MakeSlugState {
  /** What was in the field, to show it again after submitting. */
  title: string;
  slug?: string;
  error?: string;
}

export const MAXIMUM_TITLE_LENGTH = 120;
