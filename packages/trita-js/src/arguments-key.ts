function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) && !Object.getOwnPropertySymbols(value).length;
}

/**
 * Arguments as text, for a key: different arguments never give the same text. Not JSON.stringify(), which makes {} of
 * every URLSearchParams and null of undefined. The order of the fields of an object does not count.
 */
export function createArgumentsKey(args: readonly unknown[], describeOther: (value: unknown) => string): string {
  const describe = (value: unknown): string => {
    if (typeof value === "string") return JSON.stringify(value);
    if (typeof value === "bigint") return `${value}n`;
    if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") return String(value);
    if (value instanceof Date) return `Date(${value.getTime()})`;
    // Array.from() also visits the holes.
    if (Array.isArray(value)) return `[${Array.from(value, describe).join()}]`;
    if (!isPlainObject(value)) return describeOther(value);
    const fields = Object.keys(value).sort();
    return `{${fields.map((name) => `${JSON.stringify(name)}:${describe(value[name])}`).join()}}`;
  };
  return describe(args);
}
