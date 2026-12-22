/** Text is a list of characters to a for loop: without TypeScript, invalidateTags("news") would expire "n", "e", "w" and "s". */
export function requireArray(value: readonly string[], functionName: string): void {
  if (!Array.isArray(value)) throw new TypeError(`[trita] ${functionName} takes an array, such as ${functionName}(["${String(value)}"]).`);
}
