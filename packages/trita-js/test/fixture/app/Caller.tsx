"use client";

import { useState } from "react";
import { explodeOnLoad } from "./broken-functions.ts";

/**
 * A client component that gets a server function as a prop, for an inline server function (a closure in
 * a server component). Also imports explodeOnLoad, only to get that file into the build.
 */
export default function Caller({ call }: { call: (greeting: string) => Promise<string> }) {
  const [text, setText] = useState("nothing yet");
  return (
    <div>
      <button type="button" onClick={async () => setText(await call("hello"))}>
        Call
      </button>
      <output>{text}</output>
      <button type="button" onClick={() => explodeOnLoad()}>
        Load error
      </button>
    </div>
  );
}
