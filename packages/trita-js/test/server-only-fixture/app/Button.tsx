"use client";

// @ts-expect-error -- an alias, different for each test in vite-plugin.test.ts
import "code-under-test";

export default function Button() {
  return <button>Click</button>;
}
