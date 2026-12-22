"use server";

// Throws when loaded, like a "use server" file with an import that fails. Only a client component
// imports it, so the server only loads it on a call: then a 500 should come, not a 404.
if (Date.now() > 0) throw new Error("broken-functions does not load");

export async function explodeOnLoad(): Promise<void> {}
