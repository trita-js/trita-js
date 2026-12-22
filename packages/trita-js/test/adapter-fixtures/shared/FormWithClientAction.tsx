"use client";

import { useState } from "react";

/**
 * A form whose action is a function in the browser: React then adds an inline script to the page that catches
 * a submit before hydration. On a cached page a Content Security Policy allows it by its hash.
 */
export default function FormWithClientAction() {
  const [submitCount, setSubmitCount] = useState(0);
  return (
    <form action={() => setSubmitCount((count) => count + 1)}>
      <button>Submitted {submitCount} times</button>
    </form>
  );
}
