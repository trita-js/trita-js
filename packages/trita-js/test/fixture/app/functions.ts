"use server";

import { notFound, redirect } from "trita-js/server";
import { createElement, type ReactElement } from "react";
import { ServerLabel } from "./ServerLabel.tsx";

/** Server functions for the integration test: every kind of response of serverFunctions() once. */

export async function add(a: number, b: number): Promise<number> {
  return a + b;
}

/** With its own Set-Cookie on the redirect: that must go along with the response. */
export async function goToThanks(): Promise<never> {
  redirect("/thanks", 303, { headers: { "Set-Cookie": "thanks=yes; Path=/" } });
}

export async function findNothing(): Promise<never> {
  notFound();
}

export async function fail(): Promise<never> {
  throw new Error("server function fails");
}

/** JSX with a server component that uses useId(): the id must differ from the one in the page. */
export async function makeLabel(): Promise<ReactElement> {
  return createElement(ServerLabel, { text: "from a server function" });
}
