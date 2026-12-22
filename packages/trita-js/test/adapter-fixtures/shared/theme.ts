"use server";

import { getRequestCookie, memoizePerRequest, notFound, redirect, ResponseSignal, setResponseCookie } from "trita-js/server";

const readTheme = memoizePerRequest(async () => getRequestCookie("theme") ?? "none");
export async function getTheme(): Promise<string> {
  return readTheme();
}

/** Gets a string from a call, and a form without JavaScript sends FormData. */
export async function chooseTheme(input: string | FormData): Promise<string> {
  const theme = typeof input === "string" ? input : String(input.get("theme"));
  const themeBefore = await getTheme();
  setResponseCookie("theme", theme, { maxAgeSeconds: 60 });
  setResponseCookie("chosen", "yes");
  if (theme === "redirect") redirect("/thanks", 303, { headers: { "Set-Cookie": "from-redirect=yes" } });
  if (theme === "gone") throw new ResponseSignal(new Response("Gone", { status: 410 }));
  if (theme === "missing") notFound();
  if (theme === "broken") throw new Error("Broken after the cookie");
  return themeBefore;
}
