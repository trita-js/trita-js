"use client";

/** A client component with only named exports. */
export function Badge({ label }: { label: string }) {
  return <span className="badge">{label}</span>;
}
