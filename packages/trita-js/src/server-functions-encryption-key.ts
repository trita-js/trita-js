/** In a file without imports: vite.ts runs in Vite, and must not load the server runtime. */
export const ENCRYPTION_KEY_SYMBOL_NAME = "trita.serverFunctionsEncryptionKey";

/** The expression that @vitejs/plugin-rsc evaluates on the server. The fallback key ends up in the build. */
export function createEncryptionKeyExpression(fallbackKey: string): string {
  return `(globalThis[Symbol.for(${JSON.stringify(ENCRYPTION_KEY_SYMBOL_NAME)})] ?? ${JSON.stringify(fallbackKey)})`;
}
