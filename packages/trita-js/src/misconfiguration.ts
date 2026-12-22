const messagesWarnedAbout = new Set<string>();

/**
 * For a mistake that Trita.js can work around. Production only warns: a configuration that only exists there must not
 * take the site down.
 */
export function reportMisconfiguration(message: string): void {
  if (import.meta.env?.DEV) throw new Error(message);
  if (messagesWarnedAbout.has(message)) return;
  messagesWarnedAbout.add(message);
  console.warn(message);
}
