"use client";

export type BreakingPoint = "digest" | "then" | "write";

/** Fails on the server where React does not catch it for one part: when the error is read, or while React writes the HTML. */
export default function BreaksReact({ at }: { at: BreakingPoint }) {
  if (typeof window !== "undefined") return <p>In the browser</p>;
  if (at !== "write") {
    // Trita.js reads digest, and React reads then.
    throw Object.defineProperty({}, at, {
      get() {
        throw new Error(`${at} cannot be read`);
      },
    });
  }
  const media = {
    toString() {
      throw new Error("The attribute cannot be written");
    },
  };
  return (
    <>
      <link rel="stylesheet" href="/broken.css" precedence="default" media={media as unknown as string} />
      <p>With a stylesheet</p>
    </>
  );
}
