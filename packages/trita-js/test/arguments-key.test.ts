import { describe, expect, test } from "vitest";
import { createArgumentsKey } from "../src/arguments-key.ts";

const keyOf = (...args: unknown[]) => createArgumentsKey(args, () => "other");

describe("createArgumentsKey()", () => {
  test("values that look alike all have their own key", () => {
    const date = new Date(5);
    const calls: unknown[][] = [
      [], [undefined], [null], [NaN], [0], [1], [1n], ["1"], [true], ["true"], ["undefined"], ["null"], [""],
      [date], [date.toISOString()], [date.getTime()], ["Date(5)"],
      [{}], [[]], [{ a: undefined }], [{ a: null }], [{ a: 1 }], [{ a: "1" }], ['{"a":1}'],
      [1, 2], [[1, 2]], ["1,2"], [[1], 2], [["a", "b"]], ['["a","b"]'], [{ a: { b: 1 } }], [{ a: 1, b: {} }],
    ];
    expect(new Set(calls.map((args) => keyOf(...args))).size).toBe(calls.length);
  });

  test("the order of the fields does not count, that of an array does", () => {
    expect(keyOf({ a: 1, b: { c: 2, d: 3 } })).toBe(keyOf({ b: { d: 3, c: 2 }, a: 1 }));
    expect(keyOf([1, 2])).not.toBe(keyOf([2, 1]));
  });

  test("an object without a prototype is a plain object, and a hole in an array is undefined", () => {
    expect(keyOf(Object.assign(Object.create(null), { a: 1 }))).toBe(keyOf({ a: 1 }));
    const twoHoles: unknown[] = [];
    twoHoles.length = 2;
    expect(keyOf(twoHoles)).toBe(keyOf([undefined, undefined]));
  });

  test("what it cannot tell apart goes to describeOther(), also deep inside", () => {
    class Post {}
    for (const value of [new Map(), new Set(), new URL("https://example.com/"), new URLSearchParams(), /a/, new Post(), () => 1, Symbol("a"), { [Symbol("a")]: 1 }]) {
      expect(keyOf({ a: [value] })).toBe('[{"a":[other]}]');
    }
  });
});
