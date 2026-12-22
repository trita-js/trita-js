"use server";

import { getRequestHeader } from "trita-js/server";

export async function greet() {
  return `Hello from ${getRequestHeader("host")}`;
}
