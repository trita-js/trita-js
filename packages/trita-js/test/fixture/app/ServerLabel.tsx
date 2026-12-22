import { useId } from "react";

/**
 * A server component with useId(). React counts those ids per RSC render from 0; Trita.js gives every render
 * except the page its own prefix, so that they stay unique.
 */
export function ServerLabel({ text }: { text: string }) {
  const id = useId();
  return <span id={id}>{text}</span>;
}
