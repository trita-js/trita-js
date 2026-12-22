"use client";

import { useId } from "react";

/**
 * A client component with useId, like a search box or a component from Radix or React Aria: the label
 * points to the field through an id that React makes.
 */
export default function LabeledField({ label }: { label: string }) {
  const id = useId();
  return (
    <p>
      <label htmlFor={id}>{label}</label>
      <input id={id} name="field" />
    </p>
  );
}
